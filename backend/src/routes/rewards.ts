import type { AuthWarmCache, BackendApp, EntitlementWarmCache, RequireAuthMiddleware } from '../cache';
import { verifyJwt } from '../crypto';
import {
  REWARD_CATALOG,
  applyPointsRedemption,
  applyRewardsEvent,
  buildRewardsLeaderboard,
  normalizeCheckinState,
  sanitizeClientDateKey,
  type CheckinRewardsState,
  type LeaderboardMode,
  type RawUserRewardsRecord,
  type RewardItemId,
} from '../checkin-rewards';
import type { ResolveDepsFn } from './auth';

const LEADERBOARD_CACHE_TTL_MS = 15_000;

function mapRedeemPointsError(reason: 'INVALID_REWARD' | 'INSUFFICIENT_POINTS' | 'MAX_FREEZES_REACHED'): string {
  switch (reason) {
    case 'INSUFFICIENT_POINTS':
      return '当前积分不足，再练几句跟读就能兑换啦。';
    case 'MAX_FREEZES_REACHED':
      return '连卡保护冻卡已达上限（最多保留 2 张）。';
    default:
      return '无效的兑换项目。';
  }
}

export function registerRewardsRoutes(
  app: BackendApp,
  requireAuth: RequireAuthMiddleware,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
): void {
  let cachedLedgers: { loadedAtMs: number; records: RawUserRewardsRecord[] } | null = null;
  const invalidateLeaderboardCache = () => {
    cachedLedgers = null;
  };

  app.get('/v1/rewards/leaderboard', async (c) => {
    const { store } = resolveDeps(c.env);
    const todayKey = sanitizeClientDateKey(c.req.query('date'));
    const rawBoard = (c.req.query('board') || 'streak').toLowerCase();
    const board: LeaderboardMode = rawBoard === 'points' ? 'points' : 'streak';
    const rawLimit = Number(c.req.query('limit') || '10');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(30, Math.floor(rawLimit))) : 10;

    let currentUserId: string | null = null;
    const authHeader = c.req.header('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token && c.env?.JWT_SECRET) {
      const payload = await verifyJwt(token, c.env.JWT_SECRET, 'access').catch(() => null);
      if (payload?.sub) currentUserId = payload.sub;
    }

    const nowMs = Date.now();
    if (!cachedLedgers || nowMs - cachedLedgers.loadedAtMs > LEADERBOARD_CACHE_TTL_MS) {
      const rawRows = await store.listAllRewardsLedgers();
      cachedLedgers = {
        loadedAtMs: nowMs,
        records: rawRows.map((row) => ({
          userId: row.userId,
          email: row.email,
          ledger: row.ledger as Partial<CheckinRewardsState>,
        })),
      };
    }

    const leaderboard = buildRewardsLeaderboard(cachedLedgers.records, {
      todayKey,
      board,
      currentUserId,
      limit,
      nowMs,
    });

    return c.json({ ok: true, leaderboard });
  });

  app.get('/v1/rewards/state', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const todayKey = sanitizeClientDateKey(c.req.query('date'));
    const raw = (await store.getRewardsLedger(session.sub)) as Partial<CheckinRewardsState> | null;
    const { state, freezeConsumed } = normalizeCheckinState(raw, todayKey);
    if (freezeConsumed) {
      await store.saveRewardsLedger(session.sub, state as unknown as Record<string, unknown>);
      invalidateLeaderboardCache();
    }
    return c.json({ ok: true, state, catalog: REWARD_CATALOG, freezeConsumed });
  });

  app.post('/v1/rewards/event', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as {
      type?: 'checkin' | 'practice' | 'claim_goal';
      date?: string;
      score?: number | null;
    };
    if (body.type !== 'checkin' && body.type !== 'practice' && body.type !== 'claim_goal') {
      return c.json({ error: 'INVALID_REWARD_EVENT', message: '无效的打卡事件类型。' }, 400);
    }
    const todayKey = sanitizeClientDateKey(body.date);
    const raw = (await store.getRewardsLedger(session.sub)) as Partial<CheckinRewardsState> | null;
    const outcome = applyRewardsEvent(raw, { type: body.type, score: body.score }, todayKey);
    if (!outcome.alreadyDone || outcome.freezeConsumed) {
      await store.saveRewardsLedger(session.sub, outcome.state as unknown as Record<string, unknown>);
      invalidateLeaderboardCache();
    }
    return c.json({
      ok: true,
      state: outcome.state,
      pointsDelta: outcome.pointsDelta,
      milestoneBonus: outcome.milestoneBonus,
      milestoneDays: outcome.milestoneDays,
      alreadyDone: outcome.alreadyDone,
      freezeConsumed: outcome.freezeConsumed,
    });
  });

  app.post('/v1/rewards/redeem', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as {
      rewardId?: RewardItemId;
      date?: string;
    };
    const todayKey = sanitizeClientDateKey(body.date);
    const raw = (await store.getRewardsLedger(session.sub)) as Partial<CheckinRewardsState> | null;
    const result = applyPointsRedemption(raw, body.rewardId as RewardItemId, todayKey);
    if (!result.ok) {
      return c.json(
        { error: result.reason, message: mapRedeemPointsError(result.reason), state: result.state },
        400,
      );
    }

    await store.saveRewardsLedger(session.sub, result.state as unknown as Record<string, unknown>);
    invalidateLeaderboardCache();

    let entitlement = undefined;
    if (result.item.proDays > 0) {
      const updatedEnt = await store.grantProDurationDays(session.sub, result.item.proDays);
      if (updatedEnt) {
        entitlement = updatedEnt;
        warmCache.set(updatedEnt);
        authWarmCache.invalidateUserById(session.sub);
      }
    }

    return c.json({
      ok: true,
      state: result.state,
      item: result.item,
      entitlement,
    });
  });
}

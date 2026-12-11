import type { Context, MiddlewareHandler } from 'hono';
import { timingSafeEqualStr, type SessionJwtPayload } from '../crypto';
import type {
  AdminUserUpdatePatch,
  CloudPlan,
  WorkerEnv,
} from '../types';
import {
  buildDefaultRuntimeConfig,
  type AccountDisabledCache,
  type AuthWarmCache,
  type BackendApp,
  type EntitlementWarmCache,
  type RuntimeConfigWarmCache,
} from '../cache';
import type { ResolveDepsFn } from './auth';
import { renderAdminControlPanelHtml } from '../admin-ui';

type AdminMiddleware = MiddlewareHandler<{
  Bindings: WorkerEnv;
  Variables: { session?: SessionJwtPayload };
}>;

const VALID_PLANS = new Set<CloudPlan>(['free', 'trial', 'pro_monthly', 'pro_annual']);

function extractAdminKey(c: Context): string {
  const headerKey = c.req.header('X-Admin-Key')?.trim();
  if (headerKey) return headerKey;
  const auth = c.req.header('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

function generateRandomCode(prefix = 'SHADOLO'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `${prefix.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'SHADOLO'}-${body.slice(0, 4)}-${body.slice(4)}`;
}

export function registerAdminRoutes(
  app: BackendApp,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
  configCache: RuntimeConfigWarmCache,
  disabledCache: AccountDisabledCache,
): void {
  const requireAdmin: AdminMiddleware = async (c, next) => {
    const expected = c.env?.ADMIN_API_KEY?.trim() || '';
    if (!expected) {
      return c.json(
        {
          error: 'ADMIN_NOT_CONFIGURED',
          message: '服务端尚未配置 ADMIN_API_KEY（请通过 wrangler secret put ADMIN_API_KEY 或 .dev.vars 配置）。',
        },
        503,
      );
    }
    const provided = extractAdminKey(c);
    if (!provided || !timingSafeEqualStr(provided, expected)) {
      return c.json({ error: 'ADMIN_UNAUTHORIZED', message: '管理员密钥无效。' }, 401);
    }
    await next();
  };

  app.get('/admin', (c) => {
    const envLabel = c.env?.APP_ENV || 'dev';
    c.header('Cache-Control', 'no-store');
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    return c.html(renderAdminControlPanelHtml(envLabel));
  });

  app.get('/admin/api/overview', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const defaults = buildDefaultRuntimeConfig(c.env);
    const [runtime, stats] = await Promise.all([
      store.getRuntimeConfig(defaults),
      store.getAdminOverviewStats(),
    ]);
    configCache.set(runtime.config, runtime.persistedInDb);
    return c.json({
      ok: true,
      env: c.env?.APP_ENV || 'dev',
      config: runtime.config,
      persistedInDb: runtime.persistedInDb,
      stats,
    });
  });

  app.patch('/admin/api/config', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const body = (await c.req.json().catch(() => ({}))) as {
      billingEnabled?: unknown;
      cloudSpeechEnabled?: unknown;
      freeApiFirst?: unknown;
      freeTtsCharsLimit?: unknown;
      freeAsrSecondsLimit?: unknown;
      noticeBanner?: unknown;
    };

    const patch: Record<string, unknown> = {};
    if (typeof body.billingEnabled === 'boolean') patch.billingEnabled = body.billingEnabled;
    if (typeof body.cloudSpeechEnabled === 'boolean') patch.cloudSpeechEnabled = body.cloudSpeechEnabled;
    if (typeof body.freeApiFirst === 'boolean') patch.freeApiFirst = body.freeApiFirst;
    if (body.freeTtsCharsLimit !== undefined) {
      const v = Number(body.freeTtsCharsLimit);
      if (!Number.isFinite(v) || v < 0 || v > 50_000_000) {
        return c.json({ error: 'INVALID_LIMIT', message: 'freeTtsCharsLimit 需在 0 – 50,000,000 之间。' }, 400);
      }
      patch.freeTtsCharsLimit = Math.floor(v);
    }
    if (body.freeAsrSecondsLimit !== undefined) {
      const v = Number(body.freeAsrSecondsLimit);
      if (!Number.isFinite(v) || v < 0 || v > 5_000_000) {
        return c.json({ error: 'INVALID_LIMIT', message: 'freeAsrSecondsLimit 需在 0 – 5,000,000 之间。' }, 400);
      }
      patch.freeAsrSecondsLimit = Math.floor(v);
    }
    if (typeof body.noticeBanner === 'string') {
      patch.noticeBanner = body.noticeBanner.trim().slice(0, 240);
    }

    const updated = await store.updateRuntimeConfig(patch, buildDefaultRuntimeConfig(c.env));
    configCache.set(updated.config, updated.persistedInDb);
    warmCache.clear();
    return c.json({
      ok: true,
      config: updated.config,
      persistedInDb: updated.persistedInDb,
    });
  });

  app.get('/admin/api/users', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const query = c.req.query('q') || '';
    const rawPlan = c.req.query('plan') || 'all';
    const rawStatus = c.req.query('status') || 'all';
    const rawLimit = Number(c.req.query('limit') || '100');

    const plan = rawPlan === 'all' || VALID_PLANS.has(rawPlan as CloudPlan)
      ? (rawPlan as CloudPlan | 'all')
      : 'all';
    const status = rawStatus === 'active' || rawStatus === 'disabled' ? rawStatus : 'all';
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.floor(rawLimit))) : 100;

    const users = await store.listAdminUsers({ query, plan, status, limit });
    return c.json({ ok: true, users });
  });

  app.patch('/admin/api/users/:userId', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const userId = c.req.param('userId')?.trim() || '';
    if (!userId) return c.json({ error: 'INVALID_USER_ID' }, 400);

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: AdminUserUpdatePatch = {};

    if (typeof body.isDisabled === 'boolean') patch.isDisabled = body.isDisabled;
    if (typeof body.adminNote === 'string') patch.adminNote = body.adminNote.trim().slice(0, 300);
    if (typeof body.plan === 'string') {
      if (!VALID_PLANS.has(body.plan as CloudPlan)) {
        return c.json({ error: 'INVALID_PLAN', message: '无效套餐类型。' }, 400);
      }
      patch.plan = body.plan as CloudPlan;
    }
    if (body.grantDays !== undefined) {
      const days = Number(body.grantDays);
      if (!Number.isFinite(days) || days < 0 || days > 3650) {
        return c.json({ error: 'INVALID_GRANT_DAYS', message: '赠送天数需在 0 – 3650 之间。' }, 400);
      }
      if (days > 0) patch.grantDays = Math.floor(days);
    }
    if (body.ttsCharsLimit !== undefined) {
      const n = Number(body.ttsCharsLimit);
      if (!Number.isFinite(n) || n < 0 || n > 50_000_000) {
        return c.json({ error: 'INVALID_LIMIT', message: 'TTS 额度值无效。' }, 400);
      }
      patch.ttsCharsLimit = Math.floor(n);
    }
    if (body.asrSecondsLimit !== undefined) {
      const n = Number(body.asrSecondsLimit);
      if (!Number.isFinite(n) || n < 0 || n > 5_000_000) {
        return c.json({ error: 'INVALID_LIMIT', message: 'ASR 额度值无效。' }, 400);
      }
      patch.asrSecondsLimit = Math.floor(n);
    }
    if (typeof body.resetUsage === 'boolean') patch.resetUsage = body.resetUsage;

    const updated = await store.adminUpdateUser(userId, patch);
    if (!updated) {
      return c.json({ error: 'USER_NOT_FOUND', message: '找不到该用户。' }, 404);
    }

    warmCache.set(updated.entitlement);
    authWarmCache.invalidateUserById(userId);
    if (patch.isDisabled !== undefined) {
      disabledCache.set(userId, patch.isDisabled);
    } else {
      disabledCache.invalidate(userId);
    }

    return c.json({ ok: true, profile: updated.profile, entitlement: updated.entitlement });
  });

  app.get('/admin/api/redeem-codes', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const codes = await store.listRedeemCodes();
    return c.json({ ok: true, codes });
  });

  app.post('/admin/api/redeem-codes', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const body = (await c.req.json().catch(() => ({}))) as {
      code?: string;
      prefix?: string;
      plan?: string;
      durationDays?: number;
      maxUses?: number;
      expiresAt?: string | null;
      note?: string;
    };

    const plan = body.plan === 'pro_annual' ? 'pro_annual' : 'pro_monthly';
    const durationDays = Number(body.durationDays ?? (plan === 'pro_annual' ? 365 : 30));
    const maxUses = Number(body.maxUses ?? 1);
    if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) {
      return c.json({ error: 'INVALID_DURATION', message: '有效天数需在 1 – 3650 之间。' }, 400);
    }
    if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 100_000) {
      return c.json({ error: 'INVALID_MAX_USES', message: '最大次数需在 1 – 100,000 之间。' }, 400);
    }

    const rawCode = (body.code || '').trim().toUpperCase();
    const code = rawCode || generateRandomCode(body.prefix || 'SHADOLO');
    if (code.length < 4 || code.length > 64) {
      return c.json({ error: 'INVALID_CODE', message: '兑换码长度需在 4 – 64 字符之间。' }, 400);
    }

    const created = await store.createRedeemCode({
      code,
      plan,
      durationDays: Math.floor(durationDays),
      maxUses: Math.floor(maxUses),
      expiresAt: body.expiresAt || null,
      note: (body.note || '').trim().slice(0, 200),
    });
    return c.json({ ok: true, code: created }, 201);
  });

  app.delete('/admin/api/redeem-codes/:code', requireAdmin, async (c) => {
    const { store } = resolveDeps(c.env);
    const code = c.req.param('code')?.trim() || '';
    if (!code) return c.json({ error: 'INVALID_CODE' }, 400);
    const deleted = await store.deleteRedeemCode(code);
    return c.json({ ok: true, deleted });
  });
}

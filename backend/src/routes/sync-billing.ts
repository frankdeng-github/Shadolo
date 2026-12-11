import type { SyncEntityType, SyncRecord } from '../types';
import type { AuthWarmCache, BackendApp, EntitlementWarmCache, RequireAuthMiddleware } from '../cache';
import type { ResolveDepsFn } from './auth';

const ALLOWED_SYNC_ENTITIES = new Set<SyncEntityType>([
  'saved_card',
  'mistake_word',
  'session',
  'settings_pref',
]);

function mapRedeemError(reason: string): string {
  switch (reason) {
    case 'CODE_EXPIRED':
      return '该兑换码已过期。';
    case 'ALREADY_REDEEMED':
      return '你已经核销过该兑换码。';
    case 'CODE_DEPLETED':
      return '该兑换码已被使用完。';
    default:
      return '兑换码无效，请核对后重试。';
  }
}

function sanitizeSyncBatch(incoming: SyncRecord[]): SyncRecord[] {
  const sanitized: SyncRecord[] = [];
  for (const rec of incoming) {
    const cleanId = rec?.entityId?.trim() ?? '';
    if (!rec || !ALLOWED_SYNC_ENTITIES.has(rec.entityType) || !cleanId || cleanId.startsWith('__shadolo_')) {
      continue;
    }
    sanitized.push({
      entityType: rec.entityType,
      entityId: cleanId.slice(0, 200),
      payload: typeof rec.payload === 'object' && rec.payload !== null ? rec.payload : {},
      updatedAtMs: Math.max(0, Number(rec.updatedAtMs || Date.now())),
      deletedAtMs: rec.deletedAtMs != null ? Number(rec.deletedAtMs) : null,
    });
  }
  return sanitized;
}

export function registerSyncAndBillingRoutes(
  app: BackendApp,
  requireAuth: RequireAuthMiddleware,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
): void {
  app.post('/v1/sync/pull', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as { sinceMs?: number };
    const sinceMs = Math.max(0, Number(body.sinceMs || 0));
    const records = await store.pullSyncRecords(session.sub, sinceMs);
    return c.json({ ok: true, serverTimeMs: Date.now(), records });
  });

  app.post('/v1/sync/push', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as { records?: SyncRecord[] };
    const incoming = Array.isArray(body.records) ? body.records : [];
    if (incoming.length > 200) {
      return c.json({ error: 'SYNC_BATCH_TOO_LARGE', message: '单次最多同步 200 条记录。' }, 400);
    }
    const stats = await store.pushSyncRecords(session.sub, sanitizeSyncBatch(incoming));
    return c.json({ ok: true, serverTimeMs: Date.now(), ...stats });
  });

  app.post('/v1/billing/redeem', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const code = (body.code || '').trim();
    if (code.length < 4 || code.length > 64) {
      return c.json({ error: 'INVALID_CODE', message: '请输入有效的兑换码。' }, 400);
    }
    const result = await store.redeemCodeAtomic(session.sub, code);
    if (!result.ok) {
      return c.json({ error: result.reason, message: mapRedeemError(result.reason) }, 400);
    }
    warmCache.set(result.entitlement);
    authWarmCache.invalidateUserById(session.sub);
    return c.json({ ok: true, entitlement: result.entitlement });
  });
}

import type { EntitlementRecord, TtsCacheStore, WorkerEnv } from './types';
import type { SessionJwtPayload } from './crypto';
import type { Hono, MiddlewareHandler } from 'hono';

export type BackendApp = Hono<{
  Bindings: WorkerEnv;
  Variables: { session?: SessionJwtPayload };
}>;

export type RequireAuthMiddleware = MiddlewareHandler<{
  Bindings: WorkerEnv;
  Variables: { session?: SessionJwtPayload };
}>;

interface CachedEntitlementEntry {
  entitlement: EntitlementRecord;
  cachedAtMs: number;
}

const ENTITLEMENT_CACHE_TTL_MS = 60_000;
export const FAST_PATH_TTS_BUFFER_CHARS = 2_000;
export const FAST_PATH_ASR_BUFFER_SEC = 120;

export class EntitlementWarmCache {
  private entries = new Map<string, CachedEntitlementEntry>();

  get(userId: string): EntitlementRecord | null {
    const hit = this.entries.get(userId);
    if (!hit) return null;
    if (Date.now() - hit.cachedAtMs > ENTITLEMENT_CACHE_TTL_MS) {
      this.entries.delete(userId);
      return null;
    }
    return hit.entitlement;
  }

  set(ent: EntitlementRecord | undefined): void {
    if (!ent) return;
    this.entries.set(ent.userId, { entitlement: { ...ent }, cachedAtMs: Date.now() });
  }
}

export function isEntitlementActiveNow(ent: EntitlementRecord, nowMs = Date.now()): boolean {
  if (ent.plan === 'free') return false;
  if (ent.plan === 'trial' && ent.trialEndsAt && Date.parse(ent.trialEndsAt) <= nowMs) return false;
  if (
    (ent.plan === 'pro_monthly' || ent.plan === 'pro_annual') &&
    ent.proExpiresAt &&
    Date.parse(ent.proExpiresAt) <= nowMs
  ) {
    return false;
  }
  return true;
}

export function quotaErrorStatus(reason: string): 402 | 429 {
  return reason === 'TRIAL_EXPIRED' || reason === 'PRO_EXPIRED' || reason === 'FREE_PLAN'
    ? 402
    : 429;
}

export function runInBackground(
  c: { executionCtx?: { waitUntil: (promise: Promise<unknown>) => void } },
  task: Promise<unknown>,
): void {
  const safeTask = task.catch((err) => {
    console.warn('[Shadolo:bg-task]', err instanceof Error ? err.message : String(err));
  });
  try {
    c.executionCtx?.waitUntil(safeTask);
  } catch (err) {
    // Non-Workers runtimes (Node dev server / Vitest) throw when accessing c.executionCtx
    if (!(err instanceof Error) || !err.message.includes('ExecutionContext')) {
      console.warn('[Shadolo:bg-detach]', err instanceof Error ? err.message : String(err));
    }
    void safeTask;
  }
}

export class R2TtsCacheStore implements TtsCacheStore {
  constructor(private readonly bucket?: R2Bucket) {}

  async get(key: string): Promise<ArrayBuffer | null> {
    if (!this.bucket) return null;
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return obj.arrayBuffer();
  }

  async put(key: string, value: ArrayBuffer, contentType: string): Promise<void> {
    if (!this.bucket) return;
    await this.bucket.put(key, value, { httpMetadata: { contentType } });
  }
}

export class MemoryTtsCacheStore implements TtsCacheStore {
  private map = new Map<string, ArrayBuffer>();

  async get(key: string): Promise<ArrayBuffer | null> {
    return this.map.get(key) ?? null;
  }

  async put(key: string, value: ArrayBuffer): Promise<void> {
    this.map.set(key, value);
  }
}

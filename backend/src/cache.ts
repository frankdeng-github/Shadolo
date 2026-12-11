import type {
  AppRuntimeConfig,
  EntitlementRecord,
  OtpChallengeRecord,
  TtsCacheStore,
  UserProfileRecord,
  WorkerEnv,
} from './types';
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
const AUTH_USER_PREWARM_TTL_MS = 60_000;
const OTP_CACHE_MAX_TTL_MS = 10 * 60_000;
const RUNTIME_CONFIG_CACHE_TTL_MS = 15_000;
const ACCOUNT_DISABLED_CACHE_TTL_MS = 15_000;
export const FAST_PATH_TTS_BUFFER_CHARS = 2_000;
export const FAST_PATH_ASR_BUFFER_SEC = 120;

export function buildDefaultRuntimeConfig(env: WorkerEnv): AppRuntimeConfig {
  const rawBilling = env.BILLING_ENABLED_DEFAULT?.trim().toLowerCase();
  const billingEnabled =
    rawBilling === 'true'
      ? true
      : rawBilling === 'false'
        ? false
        : env.APP_ENV === 'test';
  const rawTts = Number(env.FREE_TTS_CHARS_LIMIT ?? '50000');
  const rawAsr = Number(env.FREE_ASR_SECONDS_LIMIT ?? '7200');
  return {
    billingEnabled,
    cloudSpeechEnabled: true,
    freeApiFirst: true,
    freeTtsCharsLimit: Number.isFinite(rawTts) && rawTts >= 0 ? Math.floor(rawTts) : 50_000,
    freeAsrSecondsLimit: Number.isFinite(rawAsr) && rawAsr >= 0 ? Math.floor(rawAsr) : 7_200,
    noticeBanner: '',
    updatedAt: new Date().toISOString(),
  };
}

export class RuntimeConfigWarmCache {
  private entry: { config: AppRuntimeConfig; persistedInDb: boolean; cachedAtMs: number } | null = null;

  get(): { config: AppRuntimeConfig; persistedInDb: boolean } | null {
    if (!this.entry) return null;
    if (Date.now() - this.entry.cachedAtMs > RUNTIME_CONFIG_CACHE_TTL_MS) {
      this.entry = null;
      return null;
    }
    return { config: { ...this.entry.config }, persistedInDb: this.entry.persistedInDb };
  }

  set(config: AppRuntimeConfig, persistedInDb: boolean): void {
    this.entry = { config: { ...config }, persistedInDb, cachedAtMs: Date.now() };
  }

  clear(): void {
    this.entry = null;
  }
}

export class AccountDisabledCache {
  private entries = new Map<string, { disabled: boolean; cachedAtMs: number }>();

  get(userId: string): boolean | null {
    const hit = this.entries.get(userId);
    if (!hit) return null;
    if (Date.now() - hit.cachedAtMs > ACCOUNT_DISABLED_CACHE_TTL_MS) {
      this.entries.delete(userId);
      return null;
    }
    return hit.disabled;
  }

  set(userId: string, disabled: boolean): void {
    this.entries.set(userId, { disabled, cachedAtMs: Date.now() });
  }

  invalidate(userId: string): void {
    this.entries.delete(userId);
  }
}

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

  delete(userId: string): void {
    this.entries.delete(userId);
  }

  clear(): void {
    this.entries.clear();
  }
}

export type WarmAuthUserEntry =
  | {
      kind: 'existing';
      profile: UserProfileRecord;
      entitlement: EntitlementRecord;
      cachedAtMs: number;
    }
  | {
      kind: 'missing';
      cachedAtMs: number;
    };

export class AuthWarmCache {
  private otpByEmail = new Map<string, { challenge: OtpChallengeRecord; cachedAtMs: number }>();
  private userByEmail = new Map<string, WarmAuthUserEntry>();

  getOtp(email: string): OtpChallengeRecord | null {
    const hit = this.otpByEmail.get(email);
    if (!hit) return null;
    const now = Date.now();
    if (now - hit.cachedAtMs > OTP_CACHE_MAX_TTL_MS || Date.parse(hit.challenge.expiresAt) <= now) {
      this.otpByEmail.delete(email);
      return null;
    }
    return { ...hit.challenge };
  }

  setOtp(challenge: OtpChallengeRecord): void {
    if (!challenge.id) return;
    this.otpByEmail.set(challenge.email, { challenge: { ...challenge }, cachedAtMs: Date.now() });
  }

  markOtpConsumed(email: string, id: string): void {
    const hit = this.otpByEmail.get(email);
    if (hit && hit.challenge.id === id) {
      hit.challenge = { ...hit.challenge, consumedAt: new Date().toISOString() };
    }
  }

  updateOtpAttempts(email: string, id: string, attempts: number): void {
    const hit = this.otpByEmail.get(email);
    if (hit && hit.challenge.id === id) {
      hit.challenge = { ...hit.challenge, attempts };
    }
  }

  deleteOtp(email: string): void {
    this.otpByEmail.delete(email);
  }

  getUserByEmail(email: string): WarmAuthUserEntry | null {
    const hit = this.userByEmail.get(email);
    if (!hit) return null;
    if (Date.now() - hit.cachedAtMs > AUTH_USER_PREWARM_TTL_MS) {
      this.userByEmail.delete(email);
      return null;
    }
    return hit.kind === 'existing'
      ? {
          kind: 'existing',
          profile: { ...hit.profile },
          entitlement: { ...hit.entitlement },
          cachedAtMs: hit.cachedAtMs,
        }
      : { kind: 'missing', cachedAtMs: hit.cachedAtMs };
  }

  setUserByEmail(
    email: string,
    found: { profile: UserProfileRecord; entitlement: EntitlementRecord } | null,
  ): void {
    const cachedAtMs = Date.now();
    if (found) {
      this.userByEmail.set(email, {
        kind: 'existing',
        profile: { ...found.profile },
        entitlement: { ...found.entitlement },
        cachedAtMs,
      });
    } else {
      this.userByEmail.set(email, { kind: 'missing', cachedAtMs });
    }
  }

  invalidateUserById(userId: string): void {
    for (const [email, entry] of this.userByEmail.entries()) {
      if (entry.kind === 'existing' && entry.profile.userId === userId) {
        this.userByEmail.delete(email);
      }
    }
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

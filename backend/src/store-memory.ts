import type {
  DailyUsageRecordParams,
  DataStore,
  EntitlementRecord,
  OtpChallengeRecord,
  QuotaCheckResult,
  RedeemResult,
  SyncRecord,
  UserProfileRecord,
} from './types';

interface RedeemCodeSeed {
  code: string;
  plan: 'pro_monthly' | 'pro_annual';
  durationDays: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string | null;
}

function createFreeEntitlement(userId: string, nowIso: string): EntitlementRecord {
  return {
    userId,
    plan: 'free',
    trialEligible: false,
    trialStartedAt: null,
    trialEndsAt: null,
    proExpiresAt: null,
    ttsCharsUsed: 0,
    ttsCharsLimit: 0,
    asrSecondsUsed: 0,
    asrSecondsLimit: 0,
    quotaPeriodStart: nowIso,
    trialReminderSent: false,
    updatedAt: nowIso,
  };
}

function expireEntitlementToFree(ent: EntitlementRecord, nowIso: string): void {
  ent.plan = 'free';
  ent.ttsCharsLimit = 0;
  ent.asrSecondsLimit = 0;
  ent.updatedAt = nowIso;
}

/**
 * Deterministic in-memory DataStore for unit/integration tests and zero-config local preview.
 */
export class InMemoryDataStore implements DataStore {
  private otps = new Map<string, OtpChallengeRecord[]>();
  private usersByEmail = new Map<string, UserProfileRecord>();
  private usersById = new Map<string, UserProfileRecord>();
  private entitlements = new Map<string, EntitlementRecord>();
  private usedFingerprints = new Set<string>();
  private redeemCodes = new Map<string, RedeemCodeSeed>();
  private redemptions = new Set<string>();
  private syncRecords = new Map<string, Map<string, SyncRecord>>();
  private rewardsLedgers = new Map<string, Record<string, unknown>>();
  public dailyUsage: Array<{
    day: string;
    userId: string;
    ttsChars: number;
    ttsCacheHits: number;
    asrSeconds: number;
    providerTts: string;
    providerAsr: string;
  }> = [];

  seedRedeemCode(seed: Omit<RedeemCodeSeed, 'usedCount'> & { usedCount?: number }): void {
    const code = seed.code.trim().toUpperCase();
    this.redeemCodes.set(code, { ...seed, code, usedCount: seed.usedCount ?? 0 });
  }

  /** Test helper to simulate clock / expiration changes */
  setEntitlementForTest(userId: string, patch: Partial<EntitlementRecord>): void {
    const current = this.entitlements.get(userId);
    if (!current) return;
    this.entitlements.set(userId, { ...current, ...patch });
  }

  async getLatestOtp(email: string): Promise<OtpChallengeRecord | null> {
    const list = this.otps.get(email) ?? [];
    return list.length > 0 ? list[list.length - 1] : null;
  }

  async createOtp(email: string, codeHash: string, expiresAtIso: string): Promise<OtpChallengeRecord> {
    const list = this.otps.get(email) ?? [];
    const record: OtpChallengeRecord = {
      id: crypto.randomUUID(),
      email,
      codeHash,
      expiresAt: expiresAtIso,
      attempts: 0,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
    list.push(record);
    this.otps.set(email, list);
    return { ...record };
  }

  private findOtpById(id: string): OtpChallengeRecord | null {
    for (const list of this.otps.values()) {
      const found = list.find((c) => c.id === id);
      if (found) return found;
    }
    return null;
  }

  async incrementOtpAttempts(id: string): Promise<number> {
    const found = this.findOtpById(id);
    if (!found) return 0;
    found.attempts += 1;
    return found.attempts;
  }

  async consumeOtp(id: string): Promise<boolean> {
    const found = this.findOtpById(id);
    if (!found || found.consumedAt || found.attempts >= 5 || Date.parse(found.expiresAt) <= Date.now()) {
      return false;
    }
    found.consumedAt = new Date().toISOString();
    return true;
  }

  async findExistingUserByEmail(
    email: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null> {
    const existing = this.usersByEmail.get(email);
    if (!existing) return null;
    const entitlement = this.entitlements.get(existing.userId);
    if (!entitlement) return null;
    return { profile: { ...existing }, entitlement: { ...entitlement } };
  }

  async findOrCreateUserByEmail(
    email: string,
    installFingerprint: string | null,
    trialPolicy: { days: number; ttsCharsLimit: number; asrSecondsLimit: number },
    _options?: { knownNewUser?: boolean },
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord; isNewUser: boolean }> {
    const existing = this.usersByEmail.get(email);
    if (existing) {
      const entitlement = this.entitlements.get(existing.userId)!;
      return { profile: { ...existing }, entitlement: { ...entitlement }, isNewUser: false };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const userId = crypto.randomUUID();
    const claimed = Boolean(installFingerprint && this.usedFingerprints.has(installFingerprint));
    if (installFingerprint) this.usedFingerprints.add(installFingerprint);

    const profile: UserProfileRecord = {
      userId,
      email,
      installFingerprint,
      onboardingCompleted: false,
      preferredSource: 'youtube',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const entitlement = claimed
      ? createFreeEntitlement(userId, nowIso)
      : {
          ...createFreeEntitlement(userId, nowIso),
          plan: 'trial' as const,
          trialStartedAt: nowIso,
          trialEndsAt: new Date(now.getTime() + trialPolicy.days * 24 * 3600 * 1000).toISOString(),
          ttsCharsLimit: trialPolicy.ttsCharsLimit,
          asrSecondsLimit: trialPolicy.asrSecondsLimit,
        };

    this.usersByEmail.set(email, profile);
    this.usersById.set(userId, profile);
    this.entitlements.set(userId, entitlement);

    return { profile: { ...profile }, entitlement: { ...entitlement }, isNewUser: true };
  }

  async getProfileAndEntitlement(
    userId: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null> {
    const profile = this.usersById.get(userId);
    const entitlement = this.entitlements.get(userId);
    if (!profile || !entitlement) return null;
    return { profile: { ...profile }, entitlement: { ...entitlement } };
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfileRecord, 'onboardingCompleted' | 'preferredSource'>>,
  ): Promise<void> {
    const existing = this.usersById.get(userId);
    if (!existing) return;
    const next: UserProfileRecord = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.usersById.set(userId, next);
    this.usersByEmail.set(next.email, next);
  }

  async consumeQuotaAtomic(
    userId: string,
    ttsChars: number,
    asrSeconds: number,
  ): Promise<QuotaCheckResult> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const ent = this.entitlements.get(userId);
    if (!ent) {
      return { allowed: false, reason: 'NOT_FOUND', entitlement: createFreeEntitlement(userId, nowIso) };
    }

    const expiryReason = this.checkAndApplyPlanExpiration(ent, nowMs, nowIso);
    if (expiryReason) {
      return { allowed: false, reason: expiryReason, entitlement: { ...ent } };
    }

    this.maybeRolloverProQuota(ent, nowMs, nowIso);
    const denial = this.checkQuotaLimits(ent, ttsChars, asrSeconds);
    if (denial) {
      return { allowed: false, reason: denial, entitlement: { ...ent } };
    }

    ent.ttsCharsUsed += Math.max(0, ttsChars);
    ent.asrSecondsUsed += Math.max(0, asrSeconds);
    ent.updatedAt = nowIso;
    return { allowed: true, reason: 'OK', entitlement: { ...ent } };
  }

  private checkAndApplyPlanExpiration(
    ent: EntitlementRecord,
    nowMs: number,
    nowIso: string,
  ): QuotaCheckResult['reason'] | null {
    if (ent.plan === 'trial' && ent.trialEndsAt && Date.parse(ent.trialEndsAt) <= nowMs) {
      expireEntitlementToFree(ent, nowIso);
      return 'TRIAL_EXPIRED';
    }
    const isPro = ent.plan === 'pro_monthly' || ent.plan === 'pro_annual';
    if (isPro && ent.proExpiresAt && Date.parse(ent.proExpiresAt) <= nowMs) {
      expireEntitlementToFree(ent, nowIso);
      return 'PRO_EXPIRED';
    }
    return null;
  }

  private maybeRolloverProQuota(ent: EntitlementRecord, nowMs: number, nowIso: string): void {
    const isPro = ent.plan === 'pro_monthly' || ent.plan === 'pro_annual';
    if (isPro && Date.parse(ent.quotaPeriodStart) + 30 * 24 * 3600 * 1000 <= nowMs) {
      ent.ttsCharsUsed = 0;
      ent.asrSecondsUsed = 0;
      ent.quotaPeriodStart = nowIso;
    }
  }

  private checkQuotaLimits(
    ent: EntitlementRecord,
    ttsChars: number,
    asrSeconds: number,
  ): QuotaCheckResult['reason'] | null {
    if (ent.plan === 'free') return 'FREE_PLAN';
    if (ttsChars > 0 && ent.ttsCharsUsed + ttsChars > ent.ttsCharsLimit) return 'QUOTA_EXCEEDED_TTS';
    if (asrSeconds > 0 && ent.asrSecondsUsed + asrSeconds > ent.asrSecondsLimit) return 'QUOTA_EXCEEDED_ASR';
    return null;
  }

  async recordDailyUsage(params: DailyUsageRecordParams): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const cacheDelta = params.ttsCacheHit ? 1 : 0;
    const existing = this.dailyUsage.find((r) => r.day === day && r.userId === params.userId);
    if (existing) {
      existing.ttsChars += params.ttsChars;
      existing.ttsCacheHits += cacheDelta;
      existing.asrSeconds += params.asrSeconds;
      if (params.providerTts) existing.providerTts = params.providerTts;
      if (params.providerAsr) existing.providerAsr = params.providerAsr;
      return;
    }
    this.dailyUsage.push({
      day,
      userId: params.userId,
      ttsChars: params.ttsChars,
      ttsCacheHits: cacheDelta,
      asrSeconds: params.asrSeconds,
      providerTts: params.providerTts,
      providerAsr: params.providerAsr,
    });
  }

  async redeemCodeAtomic(userId: string, rawCode: string): Promise<RedeemResult> {
    const code = rawCode.trim().toUpperCase();
    const seed = this.redeemCodes.get(code);
    if (!seed) return { ok: false, reason: 'INVALID_CODE' };
    if (seed.expiresAt && Date.parse(seed.expiresAt) <= Date.now()) {
      return { ok: false, reason: 'CODE_EXPIRED' };
    }
    const key = `${code}:${userId}`;
    if (this.redemptions.has(key)) return { ok: false, reason: 'ALREADY_REDEEMED' };
    if (seed.usedCount >= seed.maxUses) return { ok: false, reason: 'CODE_DEPLETED' };
    const ent = this.entitlements.get(userId);
    if (!ent) return { ok: false, reason: 'INVALID_CODE' };

    const nowMs = Date.now();
    const baseMs = Math.max(ent.proExpiresAt ? Date.parse(ent.proExpiresAt) : nowMs, nowMs);
    const nowIso = new Date(nowMs).toISOString();

    seed.usedCount += 1;
    this.redemptions.add(key);

    ent.plan = seed.plan;
    ent.proExpiresAt = new Date(baseMs + seed.durationDays * 24 * 3600 * 1000).toISOString();
    ent.ttsCharsUsed = 0;
    ent.ttsCharsLimit = 200_000;
    ent.asrSecondsUsed = 0;
    ent.asrSecondsLimit = 36_000;
    ent.quotaPeriodStart = nowIso;
    ent.updatedAt = nowIso;

    return { ok: true, reason: 'OK', entitlement: { ...ent } };
  }

  async pullSyncRecords(userId: string, sinceMs: number): Promise<SyncRecord[]> {
    const bucket = this.syncRecords.get(userId);
    if (!bucket) return [];
    return Array.from(bucket.values())
      .filter((r) => r.updatedAtMs > sinceMs)
      .sort((a, b) => a.updatedAtMs - b.updatedAtMs);
  }

  async pushSyncRecords(userId: string, records: SyncRecord[]): Promise<{ accepted: number; skipped: number }> {
    let bucket = this.syncRecords.get(userId);
    if (!bucket) {
      bucket = new Map();
      this.syncRecords.set(userId, bucket);
    }
    let accepted = 0;
    let skipped = 0;
    for (const rec of records) {
      const k = `${rec.entityType}:${rec.entityId}`;
      const existing = bucket.get(k);
      if (!existing || rec.updatedAtMs >= existing.updatedAtMs) {
        bucket.set(k, { ...rec });
        accepted += 1;
      } else {
        skipped += 1;
      }
    }
    return { accepted, skipped };
  }

  async listDueTrialReminders(
    windowHours: number,
  ): Promise<Array<{ userId: string; email: string; trialEndsAt: string }>> {
    const nowMs = Date.now();
    const horizonMs = nowMs + windowHours * 3600 * 1000;
    const due: Array<{ userId: string; email: string; trialEndsAt: string }> = [];
    for (const ent of this.entitlements.values()) {
      if (ent.plan !== 'trial' || ent.trialReminderSent || !ent.trialEndsAt) continue;
      const endMs = Date.parse(ent.trialEndsAt);
      if (endMs <= nowMs || endMs > horizonMs) continue;
      const profile = this.usersById.get(ent.userId);
      if (profile) {
        due.push({ userId: ent.userId, email: profile.email, trialEndsAt: ent.trialEndsAt });
      }
    }
    return due;
  }

  async markTrialReminderSent(userId: string): Promise<void> {
    const ent = this.entitlements.get(userId);
    if (ent) ent.trialReminderSent = true;
  }

  async getRewardsLedger(userId: string): Promise<Record<string, unknown> | null> {
    const found = this.rewardsLedgers.get(userId);
    return found ? structuredClone(found) : null;
  }

  async saveRewardsLedger(userId: string, ledger: Record<string, unknown>): Promise<void> {
    this.rewardsLedgers.set(userId, structuredClone(ledger));
  }

  async listAllRewardsLedgers(): Promise<
    Array<{ userId: string; email: string | null; ledger: Record<string, unknown> }>
  > {
    const out: Array<{ userId: string; email: string | null; ledger: Record<string, unknown> }> = [];
    for (const [userId, ledger] of this.rewardsLedgers.entries()) {
      const profile = this.usersById.get(userId);
      out.push({
        userId,
        email: profile?.email ?? null,
        ledger: structuredClone(ledger),
      });
    }
    return out;
  }

  async grantProDurationDays(userId: string, days: number): Promise<EntitlementRecord | null> {
    const ent = this.entitlements.get(userId);
    if (!ent || days <= 0) return null;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const currentProEnd = ent.proExpiresAt ? Date.parse(ent.proExpiresAt) : 0;
    const currentTrialEnd = ent.trialEndsAt ? Date.parse(ent.trialEndsAt) : 0;
    const baseMs = Math.max(nowMs, currentProEnd, currentTrialEnd);
    const wasFree = ent.plan === 'free';

    ent.plan = ent.plan === 'pro_annual' ? 'pro_annual' : 'pro_monthly';
    ent.proExpiresAt = new Date(baseMs + days * 24 * 3600 * 1000).toISOString();
    ent.ttsCharsLimit = Math.max(ent.ttsCharsLimit, 200_000);
    ent.asrSecondsLimit = Math.max(ent.asrSecondsLimit, 36_000);
    if (wasFree) {
      ent.ttsCharsUsed = 0;
      ent.asrSecondsUsed = 0;
      ent.quotaPeriodStart = nowIso;
    }
    ent.updatedAt = nowIso;
    return { ...ent };
  }
}

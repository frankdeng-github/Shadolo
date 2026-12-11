import type {
  CloudPlan,
  DailyUsageRecordParams,
  DataStore,
  EntitlementRecord,
  OtpChallengeRecord,
  QuotaCheckResult,
  RedeemResult,
  SyncRecord,
  UserProfileRecord,
} from './types';
import { RESERVED_REWARDS_LEDGER_ENTITY_ID } from './checkin-rewards';

function buildInitialEntitlementPayload(
  userId: string,
  fingerprintClaimed: boolean,
  nowIso: string,
  trialEndsAt: string,
  trialPolicy: { ttsCharsLimit: number; asrSecondsLimit: number },
): Record<string, unknown> {
  if (fingerprintClaimed) {
    return {
      user_id: userId,
      plan: 'free',
      trial_eligible: false,
      tts_chars_used: 0,
      tts_chars_limit: 0,
      asr_seconds_used: 0,
      asr_seconds_limit: 0,
      quota_period_start: nowIso,
    };
  }
  return {
    user_id: userId,
    plan: 'trial',
    trial_eligible: false,
    trial_started_at: nowIso,
    trial_ends_at: trialEndsAt,
    tts_chars_used: 0,
    tts_chars_limit: trialPolicy.ttsCharsLimit,
    asr_seconds_used: 0,
    asr_seconds_limit: trialPolicy.asrSecondsLimit,
    quota_period_start: nowIso,
  };
}

/**
 * Production Supabase DataStore using PostgREST + Auth Admin API + atomic RPC functions.
 */
export class SupabaseDataStore implements DataStore {
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(supabaseUrl: string, serviceRoleKey: string, fetchImpl?: typeof fetch) {
    this.baseUrl = supabaseUrl
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/rest\/v1$/i, '');
    this.serviceKey = serviceRoleKey.trim();
    this.fetchImpl = fetchImpl
      ? (input, init) => fetchImpl(input, init)
      : (input, init) => globalThis.fetch(input, init);
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const base: Record<string, string> = {
      apikey: this.serviceKey,
      'Content-Type': 'application/json',
    };
    if (!this.serviceKey.startsWith('sb_secret_')) {
      base.Authorization = `Bearer ${this.serviceKey}`;
    }
    return { ...base, ...extra };
  }

  private async rest<T>(path: string, init: RequestInit = {}): Promise<T> {
    const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...this.headers(),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => resp.statusText);
      throw new Error(`Supabase error (${resp.status}): ${detail.slice(0, 200)}`);
    }
    const text = await resp.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  private mapProfile(row: Record<string, unknown>): UserProfileRecord {
    return {
      userId: String(row.user_id),
      email: String(row.email),
      installFingerprint: row.install_fingerprint ? String(row.install_fingerprint) : null,
      onboardingCompleted: Boolean(row.onboarding_completed),
      preferredSource: String(row.preferred_source ?? 'youtube'),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapEntitlement(row: Record<string, unknown>): EntitlementRecord {
    const nowIso = new Date().toISOString();
    return {
      userId: String(row.user_id),
      plan: String(row.plan) as CloudPlan,
      trialEligible: Boolean(row.trial_eligible),
      trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
      trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
      proExpiresAt: row.pro_expires_at ? String(row.pro_expires_at) : null,
      ttsCharsUsed: Number(row.tts_chars_used ?? 0),
      ttsCharsLimit: Number(row.tts_chars_limit ?? 0),
      asrSecondsUsed: Number(row.asr_seconds_used ?? 0),
      asrSecondsLimit: Number(row.asr_seconds_limit ?? 0),
      quotaPeriodStart: String(row.quota_period_start ?? nowIso),
      trialReminderSent: Boolean(row.trial_reminder_sent),
      updatedAt: String(row.updated_at ?? nowIso),
    };
  }

  private mapOtp(row: Record<string, unknown>): OtpChallengeRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      codeHash: String(row.code_hash),
      expiresAt: String(row.expires_at),
      attempts: Number(row.attempts ?? 0),
      consumedAt: row.consumed_at ? String(row.consumed_at) : null,
      createdAt: String(row.created_at),
    };
  }

  async getLatestOtp(email: string): Promise<OtpChallengeRecord | null> {
    const rows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/email_otp_codes?email=eq.${encodeURIComponent(email)}&order=created_at.desc&limit=1`,
    );
    const row = rows[0];
    return row ? this.mapOtp(row) : null;
  }

  async createOtp(email: string, codeHash: string, expiresAtIso: string): Promise<OtpChallengeRecord> {
    const rows = await this.rest<Array<Record<string, unknown>>>('/rest/v1/email_otp_codes', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ email, code_hash: codeHash, expires_at: expiresAtIso }),
    });
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (row) return this.mapOtp(row);
    return {
      id: '',
      email,
      codeHash,
      expiresAt: expiresAtIso,
      attempts: 0,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
  }

  async incrementOtpAttempts(id: string): Promise<number> {
    const current = await this.rest<Array<{ attempts: number }>>(
      `/rest/v1/email_otp_codes?id=eq.${encodeURIComponent(id)}&select=attempts`,
    );
    const next = (current[0]?.attempts ?? 0) + 1;
    await this.rest(`/rest/v1/email_otp_codes?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ attempts: next }),
    });
    return next;
  }

  async consumeOtp(id: string): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const rows = await this.rest<Array<{ id?: string }>>(
      `/rest/v1/email_otp_codes?id=eq.${encodeURIComponent(id)}&consumed_at=is.null&attempts=lt.5&expires_at=gt.${encodeURIComponent(nowIso)}&select=id`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ consumed_at: nowIso }),
      },
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  private async ensureAuthUserId(email: string): Promise<string> {
    const createResp = await this.fetchImpl(`${this.baseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ email, email_confirm: true }),
    });
    if (createResp.ok) {
      const created = (await createResp.json()) as { id: string };
      return created.id;
    }
    const listResp = await this.rest<{ users?: Array<{ id: string; email?: string }> }>(
      '/auth/v1/admin/users?page=1&per_page=1000',
    );
    const found = listResp.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!found) {
      throw new Error(`Failed to provision Supabase auth user (${createResp.status})`);
    }
    return found.id;
  }

  private async isFingerprintClaimed(installFingerprint: string | null): Promise<boolean> {
    if (!installFingerprint) return false;
    const fpRows = await this.rest<Array<{ user_id: string }>>(
      `/rest/v1/user_profiles?install_fingerprint=eq.${encodeURIComponent(installFingerprint)}&select=user_id&limit=1`,
    );
    return fpRows.length > 0;
  }

  async findExistingUserByEmail(
    email: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null> {
    const existingProfiles = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_profiles?email=eq.${encodeURIComponent(email)}&limit=1`,
    );
    if (!existingProfiles[0]) return null;
    const profile = this.mapProfile(existingProfiles[0]);
    const entRows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(profile.userId)}&limit=1`,
    );
    if (!entRows[0]) return null;
    return { profile, entitlement: this.mapEntitlement(entRows[0]) };
  }

  private async lookupProfileAndFingerprint(
    email: string,
    installFingerprint: string | null,
  ): Promise<{ existingProfile: UserProfileRecord | null; fingerprintClaimed: boolean }> {
    if (!installFingerprint) {
      const rows = await this.rest<Array<Record<string, unknown>>>(
        `/rest/v1/user_profiles?email=eq.${encodeURIComponent(email)}&limit=1`,
      );
      return { existingProfile: rows[0] ? this.mapProfile(rows[0]) : null, fingerprintClaimed: false };
    }

    const orExpr = `(email.eq.${encodeURIComponent(JSON.stringify(email))},install_fingerprint.eq.${encodeURIComponent(JSON.stringify(installFingerprint))})`;
    const rows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_profiles?or=${orExpr}&limit=20`,
    );
    const emailLower = email.toLowerCase();
    const matchedProfile = rows.find((r) => String(r.email ?? '').toLowerCase() === emailLower);
    const fingerprintClaimed = rows.some((r) => String(r.install_fingerprint ?? '') === installFingerprint);
    if (matchedProfile) {
      return { existingProfile: this.mapProfile(matchedProfile), fingerprintClaimed };
    }
    if (rows.length >= 20) {
      const exactRows = await this.rest<Array<Record<string, unknown>>>(
        `/rest/v1/user_profiles?email=eq.${encodeURIComponent(email)}&limit=1`,
      );
      return {
        existingProfile: exactRows[0] ? this.mapProfile(exactRows[0]) : null,
        fingerprintClaimed,
      };
    }
    return { existingProfile: null, fingerprintClaimed };
  }

  async findOrCreateUserByEmail(
    email: string,
    installFingerprint: string | null,
    trialPolicy: { days: number; ttsCharsLimit: number; asrSecondsLimit: number },
    options?: { knownNewUser?: boolean },
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord; isNewUser: boolean }> {
    let fingerprintClaimed: boolean;
    let userId: string;

    if (options?.knownNewUser) {
      [userId, fingerprintClaimed] = await Promise.all([
        this.ensureAuthUserId(email),
        this.isFingerprintClaimed(installFingerprint),
      ]);
    } else {
      const lookup = await this.lookupProfileAndFingerprint(email, installFingerprint);
      if (lookup.existingProfile) {
        const entRows = await this.rest<Array<Record<string, unknown>>>(
          `/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(lookup.existingProfile.userId)}&limit=1`,
        );
        if (entRows[0]) {
          return {
            profile: lookup.existingProfile,
            entitlement: this.mapEntitlement(entRows[0]),
            isNewUser: false,
          };
        }
      }
      fingerprintClaimed = lookup.fingerprintClaimed;
      userId = lookup.existingProfile?.userId ?? (await this.ensureAuthUserId(email));
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const trialEndsAt = new Date(now.getTime() + trialPolicy.days * 24 * 3600 * 1000).toISOString();

    const [[profileRow], [entRow]] = await Promise.all([
      this.rest<Array<Record<string, unknown>>>('/rest/v1/user_profiles', {
        method: 'POST',
        headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify({
          user_id: userId,
          email,
          install_fingerprint: installFingerprint,
          onboarding_completed: false,
          preferred_source: 'youtube',
        }),
      }),
      this.rest<Array<Record<string, unknown>>>('/rest/v1/user_entitlements', {
        method: 'POST',
        headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify(
          buildInitialEntitlementPayload(userId, fingerprintClaimed, nowIso, trialEndsAt, trialPolicy),
        ),
      }),
    ]);

    return {
      profile: this.mapProfile(profileRow),
      entitlement: this.mapEntitlement(entRow),
      isNewUser: true,
    };
  }

  async getProfileAndEntitlement(
    userId: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null> {
    const encoded = encodeURIComponent(userId);
    const [profiles, ents] = await Promise.all([
      this.rest<Array<Record<string, unknown>>>(`/rest/v1/user_profiles?user_id=eq.${encoded}&limit=1`),
      this.rest<Array<Record<string, unknown>>>(`/rest/v1/user_entitlements?user_id=eq.${encoded}&limit=1`),
    ]);
    if (!profiles[0] || !ents[0]) return null;
    return { profile: this.mapProfile(profiles[0]), entitlement: this.mapEntitlement(ents[0]) };
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfileRecord, 'onboardingCompleted' | 'preferredSource'>>,
  ): Promise<void> {
    const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.onboardingCompleted !== undefined) body.onboarding_completed = patch.onboardingCompleted;
    if (patch.preferredSource !== undefined) body.preferred_source = patch.preferredSource;
    await this.rest(`/rest/v1/user_profiles?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async consumeQuotaAtomic(
    userId: string,
    ttsChars: number,
    asrSeconds: number,
  ): Promise<QuotaCheckResult> {
    const rows = await this.rest<Array<Record<string, unknown>>>('/rest/v1/rpc/consume_quota_atomic', {
      method: 'POST',
      body: JSON.stringify({
        p_user_id: userId,
        p_tts_chars: ttsChars,
        p_asr_seconds: asrSeconds,
      }),
    });
    const row = rows[0];
    const nowIso = new Date().toISOString();
    return {
      allowed: Boolean(row?.allowed),
      reason: String(row?.reason ?? 'NOT_FOUND') as QuotaCheckResult['reason'],
      entitlement: {
        userId,
        plan: String(row?.plan ?? 'free') as CloudPlan,
        trialEligible: false,
        trialStartedAt: null,
        trialEndsAt: row?.trial_ends_at ? String(row.trial_ends_at) : null,
        proExpiresAt: row?.pro_expires_at ? String(row.pro_expires_at) : null,
        ttsCharsUsed: Number(row?.tts_chars_used ?? 0),
        ttsCharsLimit: Number(row?.tts_chars_limit ?? 0),
        asrSecondsUsed: Number(row?.asr_seconds_used ?? 0),
        asrSecondsLimit: Number(row?.asr_seconds_limit ?? 0),
        quotaPeriodStart: nowIso,
        trialReminderSent: false,
        updatedAt: nowIso,
      },
    };
  }

  async recordDailyUsage(params: DailyUsageRecordParams): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const uid = encodeURIComponent(params.userId);
    const existing = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/usage_daily?day=eq.${day}&user_id=eq.${uid}&limit=1`,
    );
    const cacheDelta = params.ttsCacheHit ? 1 : 0;
    if (existing[0]) {
      await this.rest(`/rest/v1/usage_daily?day=eq.${day}&user_id=eq.${uid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          tts_chars: Number(existing[0].tts_chars ?? 0) + params.ttsChars,
          tts_cache_hits: Number(existing[0].tts_cache_hits ?? 0) + cacheDelta,
          asr_seconds: Number(existing[0].asr_seconds ?? 0) + params.asrSeconds,
          provider_tts: params.providerTts || String(existing[0].provider_tts ?? ''),
          provider_asr: params.providerAsr || String(existing[0].provider_asr ?? ''),
        }),
      });
      return;
    }
    await this.rest('/rest/v1/usage_daily', {
      method: 'POST',
      body: JSON.stringify({
        day,
        user_id: params.userId,
        tts_chars: params.ttsChars,
        tts_cache_hits: cacheDelta,
        asr_seconds: params.asrSeconds,
        provider_tts: params.providerTts,
        provider_asr: params.providerAsr,
      }),
    });
  }

  async redeemCodeAtomic(userId: string, code: string): Promise<RedeemResult> {
    const rows = await this.rest<Array<Record<string, unknown>>>('/rest/v1/rpc/redeem_code_atomic', {
      method: 'POST',
      body: JSON.stringify({ p_user_id: userId, p_code: code }),
    });
    const row = rows[0];
    if (!row || !row.ok) {
      return {
        ok: false,
        reason: String(row?.reason ?? 'INVALID_CODE') as RedeemResult['reason'],
      };
    }
    const fresh = await this.getProfileAndEntitlement(userId);
    return { ok: true, reason: 'OK', entitlement: fresh?.entitlement };
  }

  async pullSyncRecords(userId: string, sinceMs: number): Promise<SyncRecord[]> {
    const rows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_sync_records?user_id=eq.${encodeURIComponent(userId)}&updated_at_ms=gt.${Math.max(0, Math.floor(sinceMs))}&order=updated_at_ms.asc&limit=500`,
    );
    return rows
      .filter((row) => !String(row.entity_id ?? '').startsWith('__shadolo_'))
      .map((row) => ({
        entityType: String(row.entity_type) as SyncRecord['entityType'],
        entityId: String(row.entity_id),
        payload: (row.payload as Record<string, unknown>) ?? {},
        updatedAtMs: Number(row.updated_at_ms ?? 0),
        deletedAtMs: row.deleted_at_ms != null ? Number(row.deleted_at_ms) : null,
      }));
  }

  async pushSyncRecords(userId: string, records: SyncRecord[]): Promise<{ accepted: number; skipped: number }> {
    if (records.length === 0) return { accepted: 0, skipped: 0 };
    const existingRows = await this.pullSyncRecords(userId, 0);
    const existingMap = new Map<string, number>();
    for (const row of existingRows) {
      existingMap.set(`${row.entityType}:${row.entityId}`, row.updatedAtMs);
    }

    const toUpsert: Array<Record<string, unknown>> = [];
    let skipped = 0;
    for (const rec of records) {
      const prevTs = existingMap.get(`${rec.entityType}:${rec.entityId}`);
      if (prevTs !== undefined && rec.updatedAtMs < prevTs) {
        skipped += 1;
        continue;
      }
      toUpsert.push({
        user_id: userId,
        entity_type: rec.entityType,
        entity_id: rec.entityId,
        payload: rec.payload,
        updated_at_ms: rec.updatedAtMs,
        deleted_at_ms: rec.deletedAtMs,
      });
    }

    if (toUpsert.length > 0) {
      await this.rest('/rest/v1/user_sync_records?on_conflict=user_id,entity_type,entity_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify(toUpsert),
      });
    }
    return { accepted: toUpsert.length, skipped };
  }

  async listDueTrialReminders(
    windowHours: number,
  ): Promise<Array<{ userId: string; email: string; trialEndsAt: string }>> {
    const nowIso = new Date().toISOString();
    const horizonIso = new Date(Date.now() + windowHours * 3600 * 1000).toISOString();
    const rows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_entitlements?plan=eq.trial&trial_reminder_sent=eq.false&trial_ends_at=gt.${encodeURIComponent(nowIso)}&trial_ends_at=lte.${encodeURIComponent(horizonIso)}&select=user_id,trial_ends_at`,
    );
    const out: Array<{ userId: string; email: string; trialEndsAt: string }> = [];
    for (const row of rows) {
      const uid = String(row.user_id);
      const prof = await this.rest<Array<{ email: string }>>(
        `/rest/v1/user_profiles?user_id=eq.${encodeURIComponent(uid)}&select=email&limit=1`,
      );
      if (prof[0]?.email) {
        out.push({ userId: uid, email: prof[0].email, trialEndsAt: String(row.trial_ends_at) });
      }
    }
    return out;
  }

  async markTrialReminderSent(userId: string): Promise<void> {
    await this.rest(`/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ trial_reminder_sent: true, updated_at: new Date().toISOString() }),
    });
  }

  async getRewardsLedger(userId: string): Promise<Record<string, unknown> | null> {
    const rows = await this.rest<Array<{ payload?: Record<string, unknown> }>>(
      `/rest/v1/user_sync_records?user_id=eq.${encodeURIComponent(userId)}&entity_type=eq.settings_pref&entity_id=eq.${encodeURIComponent(RESERVED_REWARDS_LEDGER_ENTITY_ID)}&select=payload&limit=1`,
    );
    return rows[0]?.payload ?? null;
  }

  async saveRewardsLedger(userId: string, ledger: Record<string, unknown>): Promise<void> {
    await this.rest('/rest/v1/user_sync_records?on_conflict=user_id,entity_type,entity_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({
        user_id: userId,
        entity_type: 'settings_pref',
        entity_id: RESERVED_REWARDS_LEDGER_ENTITY_ID,
        payload: ledger,
        updated_at_ms: Date.now(),
        deleted_at_ms: null,
      }),
    });
  }

  async listAllRewardsLedgers(): Promise<
    Array<{ userId: string; email: string | null; ledger: Record<string, unknown> }>
  > {
    const [ledgerRows, profileRows] = await Promise.all([
      this.rest<Array<{ user_id?: string; payload?: Record<string, unknown> }>>(
        `/rest/v1/user_sync_records?entity_type=eq.settings_pref&entity_id=eq.${encodeURIComponent(RESERVED_REWARDS_LEDGER_ENTITY_ID)}&deleted_at_ms=is.null&select=user_id,payload&limit=500`,
      ),
      this.rest<Array<{ user_id?: string; email?: string }>>(
        '/rest/v1/user_profiles?select=user_id,email&limit=1000',
      ).catch(() => []),
    ]);

    const emailByUser = new Map<string, string>();
    for (const p of profileRows) {
      if (p.user_id && p.email) {
        emailByUser.set(String(p.user_id), String(p.email));
      }
    }

    const out: Array<{ userId: string; email: string | null; ledger: Record<string, unknown> }> = [];
    for (const row of ledgerRows) {
      if (!row.user_id || !row.payload) continue;
      const userId = String(row.user_id);
      out.push({
        userId,
        email: emailByUser.get(userId) ?? null,
        ledger: row.payload,
      });
    }
    return out;
  }

  async grantProDurationDays(userId: string, days: number): Promise<EntitlementRecord | null> {
    if (days <= 0) return null;
    const rows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    const current = rows[0] ? this.mapEntitlement(rows[0]) : null;
    if (!current) return null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const currentProEnd = current.proExpiresAt ? Date.parse(current.proExpiresAt) : 0;
    const currentTrialEnd = current.trialEndsAt ? Date.parse(current.trialEndsAt) : 0;
    const baseMs = Math.max(nowMs, currentProEnd, currentTrialEnd);
    const nextPlan: CloudPlan = current.plan === 'pro_annual' ? 'pro_annual' : 'pro_monthly';

    const patch: Record<string, unknown> = {
      plan: nextPlan,
      pro_expires_at: new Date(baseMs + days * 24 * 3600 * 1000).toISOString(),
      tts_chars_limit: Math.max(current.ttsCharsLimit, 200_000),
      asr_seconds_limit: Math.max(current.asrSecondsLimit, 36_000),
      updated_at: nowIso,
    };
    if (current.plan === 'free') {
      patch.tts_chars_used = 0;
      patch.asr_seconds_used = 0;
      patch.quota_period_start = nowIso;
    }

    const updatedRows = await this.rest<Array<Record<string, unknown>>>(
      `/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      },
    );
    return updatedRows[0] ? this.mapEntitlement(updatedRows[0]) : null;
  }
}

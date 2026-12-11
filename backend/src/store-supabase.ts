import type {
  AdminOverviewStats,
  AdminUserSummary,
  AdminUserUpdatePatch,
  AppRuntimeConfig,
  CloudPlan,
  DailyUsageRecordParams,
  DataStore,
  EntitlementRecord,
  FreeModeQuotaPolicy,
  OtpChallengeRecord,
  QuotaCheckResult,
  RedeemCodeRecord,
  RedeemResult,
  RuntimeConfigStoreResult,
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
  private static fallbackRuntimeConfig: AppRuntimeConfig | null = null;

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
      isDisabled: Boolean(row.is_disabled),
      adminNote: String(row.admin_note ?? ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapRuntimeConfigRow(row: Record<string, unknown>, defaults: AppRuntimeConfig): AppRuntimeConfig {
    return {
      billingEnabled: row.billing_enabled !== undefined ? Boolean(row.billing_enabled) : defaults.billingEnabled,
      cloudSpeechEnabled:
        row.cloud_speech_enabled !== undefined ? Boolean(row.cloud_speech_enabled) : defaults.cloudSpeechEnabled,
      freeApiFirst: row.free_api_first !== undefined ? Boolean(row.free_api_first) : defaults.freeApiFirst,
      freeTtsCharsLimit: Number(row.free_tts_chars_limit ?? defaults.freeTtsCharsLimit),
      freeAsrSecondsLimit: Number(row.free_asr_seconds_limit ?? defaults.freeAsrSecondsLimit),
      noticeBanner: String(row.notice_banner ?? defaults.noticeBanner),
      updatedAt: String(row.updated_at ?? new Date().toISOString()),
    };
  }

  private isMissingSchemaError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return (
      msg.includes('PGRST205') ||
      msg.includes('PGRST204') ||
      msg.includes('42P01') ||
      msg.includes('42703') ||
      msg.includes('does not exist') ||
      msg.includes('Could not find the')
    );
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

  private async consumeFreeModeQuota(
    userId: string,
    ttsChars: number,
    asrSeconds: number,
    freeModePolicy: FreeModeQuotaPolicy,
  ): Promise<QuotaCheckResult> {
    const encoded = encodeURIComponent(userId);
    for (let attempt = 0; attempt < 2; attempt++) {
      const rows = await this.rest<Array<Record<string, unknown>>>(
        `/rest/v1/user_entitlements?user_id=eq.${encoded}&limit=1`,
      );
      if (!rows[0]) {
        const nowIso = new Date().toISOString();
        return {
          allowed: false,
          reason: 'NOT_FOUND',
          entitlement: {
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
          },
        };
      }
      const ent = this.mapEntitlement(rows[0]);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const periodExpired = Date.parse(ent.quotaPeriodStart) + 30 * 24 * 3600 * 1000 <= nowMs;
      const baseTtsUsed = periodExpired ? 0 : ent.ttsCharsUsed;
      const baseAsrUsed = periodExpired ? 0 : ent.asrSecondsUsed;
      const effectiveTtsLimit = Math.max(ent.ttsCharsLimit, freeModePolicy.ttsCharsLimit);
      const effectiveAsrLimit = Math.max(ent.asrSecondsLimit, freeModePolicy.asrSecondsLimit);

      const view: EntitlementRecord = {
        ...ent,
        ttsCharsUsed: baseTtsUsed,
        asrSecondsUsed: baseAsrUsed,
        ttsCharsLimit: effectiveTtsLimit,
        asrSecondsLimit: effectiveAsrLimit,
        quotaPeriodStart: periodExpired ? nowIso : ent.quotaPeriodStart,
      };
      if (ttsChars > 0 && baseTtsUsed + ttsChars > effectiveTtsLimit) {
        return { allowed: false, reason: 'QUOTA_EXCEEDED_TTS', entitlement: view };
      }
      if (asrSeconds > 0 && baseAsrUsed + asrSeconds > effectiveAsrLimit) {
        return { allowed: false, reason: 'QUOTA_EXCEEDED_ASR', entitlement: view };
      }

      const nextTtsUsed = baseTtsUsed + Math.max(0, ttsChars);
      const nextAsrUsed = baseAsrUsed + Math.max(0, asrSeconds);
      if (ttsChars === 0 && asrSeconds === 0 && !periodExpired) {
        return { allowed: true, reason: 'OK', entitlement: view };
      }

      const patchBody: Record<string, unknown> = {
        tts_chars_used: nextTtsUsed,
        asr_seconds_used: nextAsrUsed,
        updated_at: nowIso,
      };
      if (periodExpired) patchBody.quota_period_start = nowIso;

      const updated = await this.rest<Array<Record<string, unknown>>>(
        `/rest/v1/user_entitlements?user_id=eq.${encoded}&tts_chars_used=eq.${ent.ttsCharsUsed}&asr_seconds_used=eq.${ent.asrSecondsUsed}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patchBody),
        },
      );
      if (updated && updated.length > 0) {
        return {
          allowed: true,
          reason: 'OK',
          entitlement: {
            ...this.mapEntitlement(updated[0]),
            ttsCharsLimit: effectiveTtsLimit,
            asrSecondsLimit: effectiveAsrLimit,
          },
        };
      }
    }
    return {
      allowed: false,
      reason: 'QUOTA_EXCEEDED_TTS',
      entitlement: (await this.getProfileAndEntitlement(userId))?.entitlement ?? {
        userId,
        plan: 'free',
        trialEligible: false,
        trialStartedAt: null,
        trialEndsAt: null,
        proExpiresAt: null,
        ttsCharsUsed: 0,
        ttsCharsLimit: freeModePolicy.ttsCharsLimit,
        asrSecondsUsed: 0,
        asrSecondsLimit: freeModePolicy.asrSecondsLimit,
        quotaPeriodStart: new Date().toISOString(),
        trialReminderSent: false,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  async consumeQuotaAtomic(
    userId: string,
    ttsChars: number,
    asrSeconds: number,
    freeModePolicy?: FreeModeQuotaPolicy | null,
  ): Promise<QuotaCheckResult> {
    if (freeModePolicy) {
      return this.consumeFreeModeQuota(userId, ttsChars, asrSeconds, freeModePolicy);
    }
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

  async getRuntimeConfig(defaults: AppRuntimeConfig): Promise<RuntimeConfigStoreResult> {
    try {
      const rows = await this.rest<Array<Record<string, unknown>>>(
        '/rest/v1/app_runtime_config?id=eq.global&limit=1',
      );
      if (rows[0]) {
        const config = this.mapRuntimeConfigRow(rows[0], defaults);
        SupabaseDataStore.fallbackRuntimeConfig = config;
        return { config, persistedInDb: true };
      }
      // Table exists but row missing -> seed global row
      const seeded = await this.rest<Array<Record<string, unknown>>>('/rest/v1/app_runtime_config', {
        method: 'POST',
        headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify({
          id: 'global',
          billing_enabled: defaults.billingEnabled,
          cloud_speech_enabled: defaults.cloudSpeechEnabled,
          free_api_first: defaults.freeApiFirst,
          free_tts_chars_limit: defaults.freeTtsCharsLimit,
          free_asr_seconds_limit: defaults.freeAsrSecondsLimit,
          notice_banner: defaults.noticeBanner,
          updated_at: defaults.updatedAt,
        }),
      });
      const config = seeded[0] ? this.mapRuntimeConfigRow(seeded[0], defaults) : { ...defaults };
      SupabaseDataStore.fallbackRuntimeConfig = config;
      return { config, persistedInDb: true };
    } catch (err) {
      if (this.isMissingSchemaError(err)) {
        const current = SupabaseDataStore.fallbackRuntimeConfig ?? { ...defaults };
        SupabaseDataStore.fallbackRuntimeConfig = current;
        return { config: { ...current }, persistedInDb: false };
      }
      throw err;
    }
  }

  async updateRuntimeConfig(
    patch: Partial<Omit<AppRuntimeConfig, 'updatedAt'>>,
    defaults: AppRuntimeConfig,
  ): Promise<RuntimeConfigStoreResult> {
    const existing = await this.getRuntimeConfig(defaults);
    const next: AppRuntimeConfig = {
      ...existing.config,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    SupabaseDataStore.fallbackRuntimeConfig = next;
    try {
      const rows = await this.rest<Array<Record<string, unknown>>>('/rest/v1/app_runtime_config?on_conflict=id', {
        method: 'POST',
        headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify({
          id: 'global',
          billing_enabled: next.billingEnabled,
          cloud_speech_enabled: next.cloudSpeechEnabled,
          free_api_first: next.freeApiFirst,
          free_tts_chars_limit: next.freeTtsCharsLimit,
          free_asr_seconds_limit: next.freeAsrSecondsLimit,
          notice_banner: next.noticeBanner,
          updated_at: next.updatedAt,
        }),
      });
      const saved = rows[0] ? this.mapRuntimeConfigRow(rows[0], defaults) : next;
      SupabaseDataStore.fallbackRuntimeConfig = saved;
      return { config: saved, persistedInDb: true };
    } catch (err) {
      if (this.isMissingSchemaError(err)) {
        return { config: { ...next }, persistedInDb: false };
      }
      throw err;
    }
  }

  async listAdminUsers(options?: {
    query?: string;
    plan?: CloudPlan | 'all';
    status?: 'all' | 'active' | 'disabled';
    limit?: number;
  }): Promise<AdminUserSummary[]> {
    const today = new Date().toISOString().slice(0, 10);
    const [profileRows, entRows, usageRows] = await Promise.all([
      this.rest<Array<Record<string, unknown>>>('/rest/v1/user_profiles?order=created_at.desc&limit=500'),
      this.rest<Array<Record<string, unknown>>>('/rest/v1/user_entitlements?limit=500'),
      this.rest<Array<Record<string, unknown>>>(`/rest/v1/usage_daily?day=eq.${today}&limit=500`).catch(() => []),
    ]);

    const entByUser = new Map<string, EntitlementRecord>();
    for (const row of entRows) {
      if (row.user_id) entByUser.set(String(row.user_id), this.mapEntitlement(row));
    }
    const usageByUser = new Map<string, { ttsChars: number; ttsCacheHits: number; asrSeconds: number }>();
    for (const row of usageRows) {
      if (!row.user_id) continue;
      usageByUser.set(String(row.user_id), {
        ttsChars: Number(row.tts_chars ?? 0),
        ttsCacheHits: Number(row.tts_cache_hits ?? 0),
        asrSeconds: Number(row.asr_seconds ?? 0),
      });
    }

    const q = options?.query?.trim().toLowerCase() ?? '';
    const planFilter = options?.plan ?? 'all';
    const statusFilter = options?.status ?? 'all';
    const limit = Math.max(1, Math.min(500, options?.limit ?? 100));

    const out: AdminUserSummary[] = [];
    for (const row of profileRows) {
      const profile = this.mapProfile(row);
      const entitlement = entByUser.get(profile.userId);
      if (!entitlement) continue;
      const disabled = Boolean(profile.isDisabled);
      if (statusFilter === 'active' && disabled) continue;
      if (statusFilter === 'disabled' && !disabled) continue;
      if (planFilter !== 'all' && entitlement.plan !== planFilter) continue;
      if (
        q &&
        !profile.email.toLowerCase().includes(q) &&
        !(profile.adminNote || '').toLowerCase().includes(q) &&
        !profile.userId.toLowerCase().includes(q)
      ) {
        continue;
      }
      const usage = usageByUser.get(profile.userId);
      out.push({
        profile,
        entitlement,
        todayTtsChars: usage?.ttsChars ?? 0,
        todayTtsCacheHits: usage?.ttsCacheHits ?? 0,
        todayAsrSeconds: usage?.asrSeconds ?? 0,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  async adminUpdateUser(
    userId: string,
    patch: AdminUserUpdatePatch,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null> {
    const existing = await this.getProfileAndEntitlement(userId);
    if (!existing) return null;

    const encoded = encodeURIComponent(userId);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (patch.isDisabled !== undefined || patch.adminNote !== undefined) {
      const profPatch: Record<string, unknown> = { updated_at: nowIso };
      if (patch.isDisabled !== undefined) profPatch.is_disabled = patch.isDisabled;
      if (patch.adminNote !== undefined) profPatch.admin_note = patch.adminNote;
      try {
        await this.rest(`/rest/v1/user_profiles?user_id=eq.${encoded}`, {
          method: 'PATCH',
          body: JSON.stringify(profPatch),
        });
      } catch (err) {
        if (this.isMissingSchemaError(err)) {
          throw new Error('请先在 Supabase SQL Editor 运行 migration_20261211_admin_control.sql 以启用封禁/备注字段。');
        }
        throw err;
      }
    }

    const ent = { ...existing.entitlement };
    const entPatch: Record<string, unknown> = {};
    if (patch.plan !== undefined) {
      entPatch.plan = patch.plan;
      ent.plan = patch.plan;
      if (patch.plan === 'free') {
        entPatch.tts_chars_limit = patch.ttsCharsLimit ?? 0;
        entPatch.asr_seconds_limit = patch.asrSecondsLimit ?? 0;
      } else if (patch.plan === 'trial') {
        if (!ent.trialEndsAt || Date.parse(ent.trialEndsAt) <= nowMs) {
          entPatch.trial_ends_at = new Date(nowMs + 7 * 24 * 3600 * 1000).toISOString();
        }
        entPatch.tts_chars_limit = patch.ttsCharsLimit ?? Math.max(ent.ttsCharsLimit, 20_000);
        entPatch.asr_seconds_limit = patch.asrSecondsLimit ?? Math.max(ent.asrSecondsLimit, 3_600);
      } else {
        if (!ent.proExpiresAt || Date.parse(ent.proExpiresAt) <= nowMs) {
          const days = patch.plan === 'pro_annual' ? 365 : 30;
          entPatch.pro_expires_at = new Date(nowMs + days * 24 * 3600 * 1000).toISOString();
        }
        entPatch.tts_chars_limit = patch.ttsCharsLimit ?? Math.max(ent.ttsCharsLimit, 200_000);
        entPatch.asr_seconds_limit = patch.asrSecondsLimit ?? Math.max(ent.asrSecondsLimit, 36_000);
      }
    }
    if (patch.grantDays && patch.grantDays > 0) {
      const baseMs = Math.max(
        nowMs,
        ent.proExpiresAt ? Date.parse(ent.proExpiresAt) : 0,
        ent.trialEndsAt ? Date.parse(ent.trialEndsAt) : 0,
      );
      if (ent.plan === 'free' || ent.plan === 'trial') {
        entPatch.plan = 'pro_monthly';
      }
      entPatch.pro_expires_at = new Date(baseMs + patch.grantDays * 24 * 3600 * 1000).toISOString();
      entPatch.tts_chars_limit = Math.max(Number(entPatch.tts_chars_limit ?? ent.ttsCharsLimit), 200_000);
      entPatch.asr_seconds_limit = Math.max(Number(entPatch.asr_seconds_limit ?? ent.asrSecondsLimit), 36_000);
    }
    if (patch.proExpiresAt !== undefined) entPatch.pro_expires_at = patch.proExpiresAt;
    if (patch.trialEndsAt !== undefined) entPatch.trial_ends_at = patch.trialEndsAt;
    if (patch.ttsCharsLimit !== undefined) entPatch.tts_chars_limit = Math.max(0, Math.floor(patch.ttsCharsLimit));
    if (patch.asrSecondsLimit !== undefined) entPatch.asr_seconds_limit = Math.max(0, Math.floor(patch.asrSecondsLimit));
    if (patch.resetUsage) {
      entPatch.tts_chars_used = 0;
      entPatch.asr_seconds_used = 0;
      entPatch.quota_period_start = nowIso;
    }

    if (Object.keys(entPatch).length > 0) {
      entPatch.updated_at = nowIso;
      await this.rest(`/rest/v1/user_entitlements?user_id=eq.${encoded}`, {
        method: 'PATCH',
        body: JSON.stringify(entPatch),
      });
    }

    return this.getProfileAndEntitlement(userId);
  }

  async getAdminOverviewStats(): Promise<AdminOverviewStats> {
    const today = new Date().toISOString().slice(0, 10);
    const [profileRows, entRows, usageRows] = await Promise.all([
      this.rest<Array<Record<string, unknown>>>('/rest/v1/user_profiles?select=user_id,is_disabled&limit=2000').catch(
        () => this.rest<Array<Record<string, unknown>>>('/rest/v1/user_profiles?select=user_id&limit=2000'),
      ),
      this.rest<Array<{ plan?: string }>>('/rest/v1/user_entitlements?select=plan&limit=2000'),
      this.rest<Array<Record<string, unknown>>>(`/rest/v1/usage_daily?day=eq.${today}&limit=2000`).catch(() => []),
    ]);

    const planCounts: Record<CloudPlan, number> = {
      free: 0,
      trial: 0,
      pro_monthly: 0,
      pro_annual: 0,
    };
    for (const row of entRows) {
      const p = String(row.plan ?? 'free') as CloudPlan;
      if (p in planCounts) planCounts[p] += 1;
    }

    return {
      totalUsers: profileRows.length,
      disabledUsers: profileRows.filter((r) => Boolean(r.is_disabled)).length,
      planCounts,
      todayActiveUsers: usageRows.length,
      todayTtsChars: usageRows.reduce((sum, r) => sum + Number(r.tts_chars ?? 0), 0),
      todayTtsCacheHits: usageRows.reduce((sum, r) => sum + Number(r.tts_cache_hits ?? 0), 0),
      todayAsrSeconds: usageRows.reduce((sum, r) => sum + Number(r.asr_seconds ?? 0), 0),
    };
  }

  async listRedeemCodes(): Promise<RedeemCodeRecord[]> {
    const rows = await this.rest<Array<Record<string, unknown>>>(
      '/rest/v1/redeem_codes?order=created_at.desc&limit=200',
    );
    return rows.map((row) => ({
      code: String(row.code),
      plan: String(row.plan) as 'pro_monthly' | 'pro_annual',
      durationDays: Number(row.duration_days ?? 30),
      maxUses: Number(row.max_uses ?? 1),
      usedCount: Number(row.used_count ?? 0),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      note: String(row.note ?? ''),
      createdAt: String(row.created_at ?? new Date().toISOString()),
    }));
  }

  async createRedeemCode(input: {
    code: string;
    plan: 'pro_monthly' | 'pro_annual';
    durationDays: number;
    maxUses: number;
    expiresAt?: string | null;
    note?: string;
  }): Promise<RedeemCodeRecord> {
    const code = input.code.trim().toUpperCase();
    const rows = await this.rest<Array<Record<string, unknown>>>('/rest/v1/redeem_codes', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        code,
        plan: input.plan,
        duration_days: Math.max(1, Math.floor(input.durationDays)),
        max_uses: Math.max(1, Math.floor(input.maxUses)),
        expires_at: input.expiresAt ?? null,
        note: input.note?.trim() ?? '',
      }),
    });
    const row = rows[0];
    return {
      code: String(row?.code ?? code),
      plan: String(row?.plan ?? input.plan) as 'pro_monthly' | 'pro_annual',
      durationDays: Number(row?.duration_days ?? input.durationDays),
      maxUses: Number(row?.max_uses ?? input.maxUses),
      usedCount: Number(row?.used_count ?? 0),
      expiresAt: row?.expires_at ? String(row.expires_at) : null,
      note: String(row?.note ?? input.note ?? ''),
      createdAt: String(row?.created_at ?? new Date().toISOString()),
    };
  }

  async deleteRedeemCode(code: string): Promise<boolean> {
    const rows = await this.rest<Array<{ code?: string }>>(
      `/rest/v1/redeem_codes?code=eq.${encodeURIComponent(code.trim().toUpperCase())}`,
      {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      },
    );
    return Array.isArray(rows) && rows.length > 0;
  }
}

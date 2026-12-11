export type CloudPlan = 'free' | 'trial' | 'pro_monthly' | 'pro_annual';

export type SyncEntityType = 'saved_card' | 'mistake_word' | 'session' | 'settings_pref';

export interface WorkerEnv {
  APP_ENV?: string;
  JWT_SECRET: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ALLOWED_ORIGINS?: string;
  TRIAL_DAYS?: string;
  TRIAL_TTS_CHARS_LIMIT?: string;
  TRIAL_ASR_SECONDS_LIMIT?: string;
  PRO_TTS_CHARS_LIMIT?: string;
  PRO_ASR_SECONDS_LIMIT?: string;
  AZURE_SPEECH_KEY?: string;
  AZURE_SPEECH_REGION?: string;
  GOOGLE_CLOUD_TTS_KEY?: string;
  SILICONFLOW_API_KEY?: string;
  GROQ_API_KEY?: string;
  TTS_CACHE?: R2Bucket;
}

export interface UserProfileRecord {
  userId: string;
  email: string;
  installFingerprint: string | null;
  onboardingCompleted: boolean;
  preferredSource: string;
  createdAt: string;
  updatedAt: string;
}

export interface EntitlementRecord {
  userId: string;
  plan: CloudPlan;
  trialEligible: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  proExpiresAt: string | null;
  ttsCharsUsed: number;
  ttsCharsLimit: number;
  asrSecondsUsed: number;
  asrSecondsLimit: number;
  quotaPeriodStart: string;
  trialReminderSent: boolean;
  updatedAt: string;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason:
    | 'OK'
    | 'NOT_FOUND'
    | 'FREE_PLAN'
    | 'TRIAL_EXPIRED'
    | 'PRO_EXPIRED'
    | 'QUOTA_EXCEEDED_TTS'
    | 'QUOTA_EXCEEDED_ASR';
  entitlement: EntitlementRecord;
}

export interface RedeemResult {
  ok: boolean;
  reason: 'OK' | 'INVALID_CODE' | 'CODE_EXPIRED' | 'ALREADY_REDEEMED' | 'CODE_DEPLETED';
  entitlement?: EntitlementRecord;
}

export interface SyncRecord {
  entityType: SyncEntityType;
  entityId: string;
  payload: Record<string, unknown>;
  updatedAtMs: number;
  deletedAtMs: number | null;
}

export interface OtpChallengeRecord {
  id: string;
  email: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  consumedAt: string | null;
  createdAt: string;
}

export interface TtsCacheStore {
  get(key: string): Promise<ArrayBuffer | null>;
  put(key: string, value: ArrayBuffer, contentType: string): Promise<void>;
}

export interface DailyUsageRecordParams {
  userId: string;
  ttsChars: number;
  ttsCacheHit: boolean;
  asrSeconds: number;
  providerTts: string;
  providerAsr: string;
}

export interface DataStore {
  getLatestOtp(email: string): Promise<OtpChallengeRecord | null>;
  createOtp(email: string, codeHash: string, expiresAtIso: string): Promise<OtpChallengeRecord>;
  incrementOtpAttempts(id: string): Promise<number>;
  consumeOtp(id: string): Promise<boolean>;

  findExistingUserByEmail(
    email: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null>;

  findOrCreateUserByEmail(
    email: string,
    installFingerprint: string | null,
    trialPolicy: { days: number; ttsCharsLimit: number; asrSecondsLimit: number },
    options?: { knownNewUser?: boolean },
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord; isNewUser: boolean }>;

  getProfileAndEntitlement(
    userId: string,
  ): Promise<{ profile: UserProfileRecord; entitlement: EntitlementRecord } | null>;

  updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfileRecord, 'onboardingCompleted' | 'preferredSource'>>,
  ): Promise<void>;

  consumeQuotaAtomic(
    userId: string,
    ttsChars: number,
    asrSeconds: number,
  ): Promise<QuotaCheckResult>;

  recordDailyUsage(params: DailyUsageRecordParams): Promise<void>;

  redeemCodeAtomic(userId: string, code: string): Promise<RedeemResult>;

  pullSyncRecords(userId: string, sinceMs: number): Promise<SyncRecord[]>;
  pushSyncRecords(userId: string, records: SyncRecord[]): Promise<{ accepted: number; skipped: number }>;

  listDueTrialReminders(windowHours: number): Promise<Array<{ userId: string; email: string; trialEndsAt: string }>>;
  markTrialReminderSent(userId: string): Promise<void>;

  getRewardsLedger(userId: string): Promise<Record<string, unknown> | null>;
  saveRewardsLedger(userId: string, ledger: Record<string, unknown>): Promise<void>;
  listAllRewardsLedgers(): Promise<
    Array<{ userId: string; email: string | null; ledger: Record<string, unknown> }>
  >;
  grantProDurationDays(userId: string, days: number): Promise<EntitlementRecord | null>;
}

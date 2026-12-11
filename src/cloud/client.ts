import type {
  CloudAuthState,
  CloudRuntimeConfig,
  CloudSyncRecord,
  CloudUserProfile,
  CloudVoiceAccent,
  CloudVoiceTier,
  EntitlementSnapshot,
} from '../core/types';
import type {
  CheckinRewardsState,
  LeaderboardMode,
  RewardCatalogItem,
  RewardItemId,
  RewardsLeaderboardSnapshot,
} from '../core/checkin-rewards';
import {
  clearAuthSession,
  loadAuthState,
  loadRuntimeConfigSync,
  saveRuntimeConfig,
  updateAuthState,
} from './auth';

export type CloudQuotaErrorCode =
  | 'QUOTA_EXCEEDED_TTS'
  | 'QUOTA_EXCEEDED_ASR'
  | 'TRIAL_EXPIRED'
  | 'PRO_EXPIRED'
  | 'FREE_PLAN'
  | 'CLOUD_SPEECH_DISABLED'
  | 'ACCOUNT_DISABLED'
  | 'AUTH_REQUIRED';

export class CloudApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly entitlement?: EntitlementSnapshot,
  ) {
    super(message);
    this.name = 'CloudApiError';
  }

  get isPaywallTrigger(): boolean {
    return (
      this.code === 'QUOTA_EXCEEDED_TTS' ||
      this.code === 'QUOTA_EXCEEDED_ASR' ||
      this.code === 'TRIAL_EXPIRED' ||
      this.code === 'PRO_EXPIRED' ||
      this.code === 'FREE_PLAN' ||
      this.code === 'CLOUD_SPEECH_DISABLED' ||
      this.code === 'ACCOUNT_DISABLED'
    );
  }
}

export type CloudQuotaListener = (event: {
  code: CloudQuotaErrorCode;
  entitlement?: EntitlementSnapshot;
}) => void;

const quotaListeners = new Set<CloudQuotaListener>();

export function onCloudQuotaBlocked(listener: CloudQuotaListener): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

function notifyQuotaBlocked(code: CloudQuotaErrorCode, entitlement?: EntitlementSnapshot): void {
  for (const listener of quotaListeners) {
    listener({ code, entitlement });
  }
}

function getCloudApiBaseUrl(): string {
  const configured =
    typeof import.meta.env?.VITE_SHADOLO_API_BASE === 'string'
      ? import.meta.env.VITE_SHADOLO_API_BASE.trim()
      : '';
  return (configured || 'https://shadolo-api.shadolo-studio.workers.dev').replace(/\/+$/, '');
}

export interface CloudClientDeps {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class ShadoloCloudClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(deps: CloudClientDeps = {}) {
    this.baseUrl = (deps.baseUrl || getCloudApiBaseUrl()).replace(/\/+$/, '');
    this.fetchImpl = deps.fetchImpl
      ? (input, init) => deps.fetchImpl!(input, init)
      : (input, init) => globalThis.fetch(input, init);
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit = {},
    options: { requireAuth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const auth = options.requireAuth ? await loadAuthState() : null;
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (!(init.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.requireAuth) {
      if (!auth?.accessToken) {
        notifyQuotaBlocked('AUTH_REQUIRED');
        throw new CloudApiError('AUTH_REQUIRED', '请先登录 Shadolo 账号。', 401);
      }
      headers.Authorization = `Bearer ${auth.accessToken}`;
    }

    const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (resp.status === 401 && options.requireAuth && options.retryOn401 !== false && auth?.refreshToken) {
      const refreshed = await this.refreshSession(auth.refreshToken);
      if (refreshed) {
        return this.requestJson<T>(path, init, { ...options, retryOn401: false });
      }
    }

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      await this.throwResponseError(resp.status, data, resp.statusText || 'Cloud request failed');
    }

    return data as T;
  }

  private async throwResponseError(
    status: number,
    data: Record<string, unknown>,
    fallbackMessage: string,
  ): Promise<never> {
    const code = String(data.error || `HTTP_${status}`);
    const message = String(data.message || fallbackMessage);
    const ent = data.entitlement as EntitlementSnapshot | undefined;
    if (ent) {
      await this.patchLocalEntitlement(ent);
    }
    if (code === 'ACCOUNT_DISABLED') {
      await clearAuthSession();
    }
    const err = new CloudApiError(code, message, status, ent);
    if (err.isPaywallTrigger) {
      notifyQuotaBlocked(code as CloudQuotaErrorCode, ent);
    }
    throw err;
  }

  private persistAuthenticatedSession(data: {
    accessToken: string;
    refreshToken: string;
    profile: CloudUserProfile;
    entitlement: EntitlementSnapshot;
    runtimeConfig?: Partial<CloudRuntimeConfig>;
  }): Promise<CloudAuthState> {
    if (data.runtimeConfig) {
      saveRuntimeConfig(data.runtimeConfig);
    }
    return updateAuthState((latest) => ({
      ...latest,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      profile: data.profile,
      entitlement: data.entitlement,
      onboardingDismissed: true,
    }));
  }

  private async patchLocalEntitlement(entitlement: EntitlementSnapshot): Promise<void> {
    await updateAuthState((current) => ({ ...current, entitlement }));
  }

  async fetchRuntimeConfig(): Promise<CloudRuntimeConfig> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/config`, { method: 'GET' });
      if (!resp.ok) return loadRuntimeConfigSync();
      const data = (await resp.json().catch(() => ({}))) as {
        config?: Partial<CloudRuntimeConfig>;
      };
      if (data.config) {
        return saveRuntimeConfig(data.config);
      }
      return loadRuntimeConfigSync();
    } catch {
      return loadRuntimeConfigSync();
    }
  }

  async sendEmailOtp(email: string): Promise<{ ok: boolean; expiresInSec: number }> {
    return this.requestJson('/v1/auth/email/send-otp', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async verifyEmailOtp(email: string, code: string): Promise<CloudAuthState> {
    const current = await loadAuthState();
    const data = await this.requestJson<{
      ok: boolean;
      accessToken: string;
      refreshToken: string;
      profile: CloudUserProfile;
      entitlement: EntitlementSnapshot;
      runtimeConfig?: Partial<CloudRuntimeConfig>;
    }>('/v1/auth/email/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email,
        code,
        installFingerprint: current.installFingerprint,
      }),
    });

    return this.persistAuthenticatedSession(data);
  }

  async refreshSession(refreshToken: string): Promise<CloudAuthState | null> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          await clearAuthSession();
        }
        return null;
      }
      const data = (await resp.json()) as {
        accessToken: string;
        refreshToken: string;
        profile: CloudUserProfile;
        entitlement: EntitlementSnapshot;
        runtimeConfig?: Partial<CloudRuntimeConfig>;
      };
      return this.persistAuthenticatedSession(data);
    } catch {
      return null;
    }
  }

  async fetchMe(): Promise<{ profile: CloudUserProfile; entitlement: EntitlementSnapshot }> {
    const data = await this.requestJson<{
      ok: boolean;
      profile: CloudUserProfile;
      entitlement: EntitlementSnapshot;
      runtimeConfig?: Partial<CloudRuntimeConfig>;
    }>('/v1/me', { method: 'GET' }, { requireAuth: true });
    if (data.runtimeConfig) {
      saveRuntimeConfig(data.runtimeConfig);
    }
    await updateAuthState((latest) => ({
      ...latest,
      profile: data.profile,
      entitlement: data.entitlement,
      onboardingDismissed: true,
    }));
    return { profile: data.profile, entitlement: data.entitlement };
  }

  async updateProfile(patch: {
    onboardingCompleted?: boolean;
    preferredSource?: string;
  }): Promise<void> {
    const data = await this.requestJson<{
      profile?: CloudUserProfile;
      entitlement?: EntitlementSnapshot;
    }>(
      '/v1/me',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
      { requireAuth: true },
    );
    await updateAuthState((latest) => ({
      ...latest,
      profile: data.profile ?? latest.profile,
      entitlement: data.entitlement ?? latest.entitlement,
    }));
  }

  async synthesizeTts(params: {
    text: string;
    lang: string;
    accent?: CloudVoiceAccent;
    tier?: CloudVoiceTier;
  }): Promise<{ blob: Blob; cacheStatus: string; provider: string }> {
    const auth = await loadAuthState();
    if (!auth.accessToken) {
      notifyQuotaBlocked('AUTH_REQUIRED');
      throw new CloudApiError('AUTH_REQUIRED', '请先登录 Shadolo 账号以使用云端发音。', 401);
    }

    const execute = async (token: string) =>
      this.fetchImpl(`${this.baseUrl}/v1/tts/synthesize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(params),
      });

    let resp = await execute(auth.accessToken);
    if (resp.status === 401 && auth.refreshToken) {
      const refreshed = await this.refreshSession(auth.refreshToken);
      if (refreshed?.accessToken) {
        resp = await execute(refreshed.accessToken);
      }
    }

    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      await this.throwResponseError(resp.status, data, `Cloud TTS failed (${resp.status})`);
    }

    const usedHeader = Number(resp.headers.get('X-Shadolo-Tts-Used'));
    const limitHeader = Number(resp.headers.get('X-Shadolo-Tts-Limit'));
    if (Number.isFinite(usedHeader) && Number.isFinite(limitHeader) && auth.entitlement) {
      void this.patchLocalEntitlement({
        ...auth.entitlement,
        ttsCharsUsed: usedHeader,
        ttsCharsLimit: limitHeader,
      });
    }

    const blob = await resp.blob();
    return {
      blob,
      cacheStatus: resp.headers.get('X-Shadolo-Cache') || 'MISS',
      provider: resp.headers.get('X-Shadolo-Provider') || 'shadolo-cloud',
    };
  }

  async transcribeAsr(params: {
    blob: Blob;
    filename: string;
    durationSec: number;
    lang?: string;
  }): Promise<{ text: string; provider: string; entitlement?: EntitlementSnapshot }> {
    const form = new FormData();
    form.append('file', params.blob, params.filename);
    form.append('durationSec', String(Math.max(1, Math.ceil(params.durationSec))));
    if (params.lang) form.append('lang', params.lang);

    const data = await this.requestJson<{
      ok: boolean;
      text: string;
      provider: string;
      entitlement?: EntitlementSnapshot;
    }>('/v1/asr/transcribe', { method: 'POST', body: form }, { requireAuth: true });

    if (data.entitlement) {
      void this.patchLocalEntitlement(data.entitlement);
    }
    return { text: data.text, provider: data.provider, entitlement: data.entitlement };
  }

  async redeemCode(code: string): Promise<EntitlementSnapshot> {
    const data = await this.requestJson<{
      ok: boolean;
      entitlement: EntitlementSnapshot;
    }>(
      '/v1/billing/redeem',
      { method: 'POST', body: JSON.stringify({ code }) },
      { requireAuth: true },
    );
    await this.patchLocalEntitlement(data.entitlement);
    return data.entitlement;
  }

  async pullSync(sinceMs: number): Promise<{ serverTimeMs: number; records: CloudSyncRecord[] }> {
    return this.requestJson(
      '/v1/sync/pull',
      { method: 'POST', body: JSON.stringify({ sinceMs }) },
      { requireAuth: true },
    );
  }

  async pushSync(records: CloudSyncRecord[]): Promise<{ accepted: number; skipped: number; serverTimeMs: number }> {
    return this.requestJson(
      '/v1/sync/push',
      { method: 'POST', body: JSON.stringify({ records }) },
      { requireAuth: true },
    );
  }

  async fetchRewardsState(dateKey: string): Promise<{
    state: CheckinRewardsState;
    freezeConsumed: boolean;
  }> {
    return this.requestJson(
      `/v1/rewards/state?date=${encodeURIComponent(dateKey)}`,
      { method: 'GET' },
      { requireAuth: true },
    );
  }

  async fetchRewardsLeaderboard(
    dateKey: string,
    board: LeaderboardMode = 'streak',
    limit = 10,
  ): Promise<{ leaderboard: RewardsLeaderboardSnapshot }> {
    const auth = await loadAuthState();
    const headers: Record<string, string> = {};
    if (auth.accessToken) {
      headers.Authorization = `Bearer ${auth.accessToken}`;
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/v1/rewards/leaderboard?date=${encodeURIComponent(dateKey)}&board=${encodeURIComponent(board)}&limit=${limit}`,
      { method: 'GET', headers },
    );
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      leaderboard?: RewardsLeaderboardSnapshot;
      message?: string;
    };
    if (!resp.ok || !data.leaderboard) {
      throw new CloudApiError(
        'LEADERBOARD_FETCH_FAILED',
        data.message || `Leaderboard request failed (${resp.status})`,
        resp.status,
      );
    }
    return { leaderboard: data.leaderboard };
  }

  async recordRewardsEvent(params: {
    type: 'checkin' | 'practice' | 'claim_goal';
    date: string;
    score?: number | null;
  }): Promise<{
    state: CheckinRewardsState;
    pointsDelta: number;
    milestoneBonus: number;
    milestoneDays: number | null;
    alreadyDone: boolean;
    freezeConsumed: boolean;
  }> {
    return this.requestJson(
      '/v1/rewards/event',
      { method: 'POST', body: JSON.stringify(params) },
      { requireAuth: true },
    );
  }

  async redeemPointsReward(
    rewardId: RewardItemId,
    date: string,
  ): Promise<{
    state: CheckinRewardsState;
    item: RewardCatalogItem;
    entitlement?: EntitlementSnapshot;
  }> {
    const data = await this.requestJson<{
      ok: boolean;
      state: CheckinRewardsState;
      item: RewardCatalogItem;
      entitlement?: EntitlementSnapshot;
    }>(
      '/v1/rewards/redeem',
      { method: 'POST', body: JSON.stringify({ rewardId, date }) },
      { requireAuth: true },
    );
    if (data.entitlement) {
      await this.patchLocalEntitlement(data.entitlement);
    }
    return { state: data.state, item: data.item, entitlement: data.entitlement };
  }
}

export const defaultCloudClient = new ShadoloCloudClient();

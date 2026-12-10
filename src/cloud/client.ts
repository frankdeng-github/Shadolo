import type {
  CloudAuthState,
  CloudSyncRecord,
  CloudUserProfile,
  CloudVoiceAccent,
  CloudVoiceTier,
  EntitlementSnapshot,
} from '../core/types';
import { clearAuthSession, loadAuthState, updateAuthState } from './auth';

export type CloudQuotaErrorCode =
  | 'QUOTA_EXCEEDED_TTS'
  | 'QUOTA_EXCEEDED_ASR'
  | 'TRIAL_EXPIRED'
  | 'PRO_EXPIRED'
  | 'FREE_PLAN'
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
      this.code === 'FREE_PLAN'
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
  return (configured || 'https://api.shadolo.com').replace(/\/+$/, '');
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
    const auth = await loadAuthState();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (!(init.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.requireAuth) {
      if (!auth.accessToken) {
        notifyQuotaBlocked('AUTH_REQUIRED');
        throw new CloudApiError('AUTH_REQUIRED', '请先登录 Shadolo 账号。', 401);
      }
      headers.Authorization = `Bearer ${auth.accessToken}`;
    }

    const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (resp.status === 401 && options.requireAuth && options.retryOn401 !== false && auth.refreshToken) {
      const refreshed = await this.refreshSession(auth.refreshToken);
      if (refreshed) {
        return this.requestJson<T>(path, init, { ...options, retryOn401: false });
      }
    }

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const code = String(data.error || `HTTP_${resp.status}`);
      const message = String(data.message || resp.statusText || 'Cloud request failed');
      const ent = data.entitlement as EntitlementSnapshot | undefined;
      if (ent) {
        await this.patchLocalEntitlement(ent);
      }
      const err = new CloudApiError(code, message, resp.status, ent);
      if (err.isPaywallTrigger) {
        notifyQuotaBlocked(code as CloudQuotaErrorCode, ent);
      }
      throw err;
    }

    return data as T;
  }

  private async patchLocalEntitlement(entitlement: EntitlementSnapshot): Promise<void> {
    await updateAuthState((current) => ({ ...current, entitlement }));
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
    }>('/v1/auth/email/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email,
        code,
        installFingerprint: current.installFingerprint,
      }),
    });

    return updateAuthState((latest) => ({
      ...latest,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      profile: data.profile,
      entitlement: data.entitlement,
      onboardingDismissed: true,
    }));
  }

  async refreshSession(refreshToken: string): Promise<CloudAuthState | null> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!resp.ok) {
        // Only clear saved login when the refresh token is explicitly rejected (401).
        // Never log the user out on transient 5xx / gateway restarts / rate limits.
        if (resp.status === 401) {
          await clearAuthSession();
        }
        return null;
      }
      const data = (await resp.json()) as {
        accessToken: string;
        refreshToken: string;
        profile: CloudUserProfile;
        entitlement: EntitlementSnapshot;
      };
      return updateAuthState((latest) => ({
        ...latest,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        profile: data.profile,
        entitlement: data.entitlement,
        onboardingDismissed: true,
      }));
    } catch {
      return null;
    }
  }

  async fetchMe(): Promise<{ profile: CloudUserProfile; entitlement: EntitlementSnapshot }> {
    const data = await this.requestJson<{
      ok: boolean;
      profile: CloudUserProfile;
      entitlement: EntitlementSnapshot;
    }>('/v1/me', { method: 'GET' }, { requireAuth: true });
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
      const code = String(data.error || `HTTP_${resp.status}`);
      const ent = data.entitlement as EntitlementSnapshot | undefined;
      if (ent) await this.patchLocalEntitlement(ent);
      const err = new CloudApiError(code, String(data.message || `Cloud TTS failed (${resp.status})`), resp.status, ent);
      if (err.isPaywallTrigger) notifyQuotaBlocked(code as CloudQuotaErrorCode, ent);
      throw err;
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
}

export const defaultCloudClient = new ShadoloCloudClient();

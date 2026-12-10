import type { CloudAuthState, EntitlementSnapshot } from '../core/types';
import { logIgnoredError } from '../core/log';

const AUTH_STORAGE_KEY = 'shadolo_cloud_auth_v1';

const localListeners = new Set<(state: CloudAuthState) => void>();
let authWriteQueue: Promise<void> = Promise.resolve();

function generateInstallFingerprint(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ext_${crypto.randomUUID()}`;
  }
  return `ext_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function createDefaultAuthState(installFingerprint?: string): CloudAuthState {
  return {
    accessToken: null,
    refreshToken: null,
    profile: null,
    entitlement: null,
    installFingerprint: installFingerprint || generateInstallFingerprint(),
    lastSyncAtMs: 0,
    onboardingDismissed: false,
  };
}

function normalizeAuthState(raw: Partial<CloudAuthState> | undefined): CloudAuthState {
  const base = createDefaultAuthState(raw?.installFingerprint);
  if (!raw) return base;
  return {
    accessToken: raw.accessToken ?? null,
    refreshToken: raw.refreshToken ?? null,
    profile: raw.profile ?? null,
    entitlement: raw.entitlement ?? null,
    installFingerprint: raw.installFingerprint || base.installFingerprint,
    lastSyncAtMs: typeof raw.lastSyncAtMs === 'number' ? raw.lastSyncAtMs : 0,
    onboardingDismissed: Boolean(raw.onboardingDismissed),
  };
}

function readLocalMirror(): Partial<CloudAuthState> | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<CloudAuthState>) : undefined;
  } catch {
    return undefined;
  }
}

function writeLocalMirror(state: CloudAuthState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(state));
    }
  } catch (err) {
    logIgnoredError('cloud-auth:mirror-write', err);
  }
}

export async function loadAuthState(): Promise<CloudAuthState> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(AUTH_STORAGE_KEY);
      const fromChrome = result[AUTH_STORAGE_KEY] as Partial<CloudAuthState> | undefined;
      const fromMirror = readLocalMirror();
      // Prefer chrome.storage.local when it has a session; recover from mirror if chrome storage was blank
      const existing =
        fromChrome?.accessToken || !fromMirror?.accessToken ? (fromChrome ?? fromMirror) : fromMirror;
      const normalized = normalizeAuthState(existing);
      if (!fromChrome?.installFingerprint || (!fromChrome?.accessToken && normalized.accessToken)) {
        await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: normalized });
      }
      writeLocalMirror(normalized);
      return normalized;
    }
    const parsed = readLocalMirror();
    const normalized = normalizeAuthState(parsed);
    if (!parsed?.installFingerprint) {
      writeLocalMirror(normalized);
    }
    return normalized;
  } catch {
    return createDefaultAuthState();
  }
}

export async function saveAuthState(next: CloudAuthState): Promise<void> {
  const normalized = normalizeAuthState(next);
  const run = async () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: normalized });
      }
      writeLocalMirror(normalized);
    } finally {
      for (const listener of localListeners) {
        listener(normalized);
      }
    }
  };
  const op = authWriteQueue.then(run, run);
  authWriteQueue = op.catch(() => {});
  await op;
}

/**
 * Serialized atomic state patcher — prevents concurrent entitlement/sync updates
 * from ever clobbering accessToken or refreshToken with stale closures.
 */
export async function updateAuthState(
  updater: (current: CloudAuthState) => CloudAuthState,
): Promise<CloudAuthState> {
  let result = createDefaultAuthState();
  const run = async () => {
    const current = await loadAuthState();
    result = normalizeAuthState(updater(current));
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: result });
      }
      writeLocalMirror(result);
    } finally {
      for (const listener of localListeners) {
        listener(result);
      }
    }
  };
  const op = authWriteQueue.then(run, run);
  authWriteQueue = op.catch(() => {});
  await op;
  return result;
}

export async function clearAuthSession(): Promise<CloudAuthState> {
  return updateAuthState((current) => ({
    ...current,
    accessToken: null,
    refreshToken: null,
    profile: null,
    entitlement: null,
    lastSyncAtMs: 0,
  }));
}

export function onAuthStateChanged(listener: (next: CloudAuthState) => void): () => void {
  localListeners.add(listener);
  let chromeHandler:
    | ((changes: Record<string, chrome.storage.StorageChange>, areaName: string) => void)
    | null = null;
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chromeHandler = (changes, areaName) => {
      if (areaName !== 'local' || !changes[AUTH_STORAGE_KEY]) return;
      listener(normalizeAuthState(changes[AUTH_STORAGE_KEY].newValue as Partial<CloudAuthState> | undefined));
    };
    chrome.storage.onChanged.addListener(chromeHandler);
  }
  return () => {
    localListeners.delete(listener);
    if (chromeHandler && typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(chromeHandler);
    }
  };
}

export function isSignedIn(auth: CloudAuthState | null | undefined): boolean {
  return Boolean(auth?.accessToken && auth?.profile?.userId);
}

export function hasActiveCloudPlan(ent: EntitlementSnapshot | null | undefined): boolean {
  if (!ent) return false;
  if (ent.plan === 'free') return false;
  const now = Date.now();
  if (ent.plan === 'trial' && ent.trialEndsAt && Date.parse(ent.trialEndsAt) <= now) {
    return false;
  }
  if (
    (ent.plan === 'pro_monthly' || ent.plan === 'pro_annual') &&
    ent.proExpiresAt &&
    Date.parse(ent.proExpiresAt) <= now
  ) {
    return false;
  }
  return true;
}

export function computeTrialDaysLeft(ent: EntitlementSnapshot | null | undefined, nowMs = Date.now()): number {
  if (!ent || ent.plan !== 'trial' || !ent.trialEndsAt) return 0;
  const diffMs = Date.parse(ent.trialEndsAt) - nowMs;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 3600 * 1000));
}

export function computeQuotaRatios(ent: EntitlementSnapshot | null | undefined): {
  ttsPct: number;
  asrPct: number;
  isLow: boolean;
  isExhausted: boolean;
} {
  if (!ent) {
    return { ttsPct: 0, asrPct: 0, isLow: false, isExhausted: true };
  }
  const ttsPct = ent.ttsCharsLimit > 0 ? Math.min(100, Math.round((ent.ttsCharsUsed / ent.ttsCharsLimit) * 100)) : 100;
  const asrPct = ent.asrSecondsLimit > 0 ? Math.min(100, Math.round((ent.asrSecondsUsed / ent.asrSecondsLimit) * 100)) : 100;
  return {
    ttsPct,
    asrPct,
    isLow: ttsPct >= 80 || asrPct >= 80,
    isExhausted: !hasActiveCloudPlan(ent) || ttsPct >= 100 || asrPct >= 100,
  };
}

export function shouldShowTrialTimeline(auth: CloudAuthState | null | undefined): boolean {
  if (!auth?.profile) return true; // Signed-out user eligible for 7-day no-card trial
  const ent = auth.entitlement;
  if (!ent) return false;
  return ent.plan === 'trial' && hasActiveCloudPlan(ent);
}

export function computeAnnualSavingsPct(monthlyPrice: number, annualPrice: number): number {
  if (monthlyPrice <= 0 || annualPrice <= 0) return 0;
  return Math.max(0, Math.round((1 - annualPrice / (monthlyPrice * 12)) * 100));
}

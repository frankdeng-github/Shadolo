import { DEFAULT_SETTINGS, type UserSettings } from '../core/types';
import { logIgnoredError } from '../core/log';

const STORAGE_KEY = 'shadolo_user_settings_v1';

/**
 * Merges persisted partial settings with clean built-in defaults.
 * BYOK provider keys are never hydrated from build-time environment variables;
 * they live exclusively in `chrome.storage.local` (or users use Shadolo Cloud).
 */
function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!raw) return base;

  return {
    ...base,
    ...raw,
    googleCloud: { ...base.googleCloud, ...(raw.googleCloud ?? {}) },
    gemini: { ...base.gemini, ...(raw.gemini ?? {}) },
    openaiCompat: { ...base.openaiCompat, ...(raw.openaiCompat ?? {}) },
    asrCompat: { ...base.asrCompat, ...(raw.asrCompat ?? {}) },
    azure: { ...base.azure, ...(raw.azure ?? {}) },
    elevenlabs: { ...base.elevenlabs, ...(raw.elevenlabs ?? {}) },
  };
}

export async function loadSettings(): Promise<UserSettings> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(STORAGE_KEY);
      return mergeSettings(result[STORAGE_KEY] as Partial<UserSettings> | undefined);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    return mergeSettings(raw ? (JSON.parse(raw) as Partial<UserSettings>) : undefined);
  } catch (err) {
    logIgnoredError('settings:load', err);
    return mergeSettings(undefined);
  }
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: settings });
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function onSettingsChanged(listener: (next: UserSettings) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    listener(mergeSettings(changes[STORAGE_KEY].newValue as Partial<UserSettings> | undefined));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

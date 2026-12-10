import { DEFAULT_SETTINGS, type UserSettings } from '../core/types';

const STORAGE_KEY = 'shadolo_user_settings_v1';

function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    openaiCompat: {
      ...DEFAULT_SETTINGS.openaiCompat,
      ...(raw.openaiCompat ?? {}),
    },
    azure: {
      ...DEFAULT_SETTINGS.azure,
      ...(raw.azure ?? {}),
    },
    elevenlabs: {
      ...DEFAULT_SETTINGS.elevenlabs,
      ...(raw.elevenlabs ?? {}),
    },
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
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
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

import {
  DEFAULT_SETTINGS,
  type AsrProviderId,
  type TtsProviderId,
  type UserSettings,
} from '../core/types';

const STORAGE_KEY = 'shadolo_user_settings_v1';

/**
 * Optional local build-time defaults injected from gitignored `.env.local`.
 * Always empty in clean repository builds so no personal credentials ever enter Git.
 */
function getLocalEnvDefaults(): Partial<UserSettings> {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const googleCloudKey = env.VITE_SHADOLO_GOOGLE_CLOUD_TTS_KEY?.trim() || '';
  const geminiKey = env.VITE_SHADOLO_GEMINI_API_KEY?.trim() || '';
  const openaiKey = env.VITE_SHADOLO_OPENAI_API_KEY?.trim() || '';
  const asrKey = env.VITE_SHADOLO_ASR_API_KEY?.trim() || '';
  if (!googleCloudKey && !geminiKey && !openaiKey && !asrKey) return {};

  const defaultTts: TtsProviderId = googleCloudKey
    ? 'google-cloud'
    : geminiKey
      ? 'gemini'
      : 'openai-compat';
  const ttsProvider = (env.VITE_SHADOLO_TTS_PROVIDER as TtsProviderId | undefined) || defaultTts;
  const asrProvider = (env.VITE_SHADOLO_ASR_PROVIDER as AsrProviderId | undefined) || 'openai-compat';
  const reuseTtsAuth =
    env.VITE_SHADOLO_ASR_REUSE_TTS !== undefined
      ? env.VITE_SHADOLO_ASR_REUSE_TTS.trim().toLowerCase() !== 'false'
      : ttsProvider === 'openai-compat';

  return {
    ttsProvider,
    googleCloud: {
      apiKey: googleCloudKey,
      voice: env.VITE_SHADOLO_GOOGLE_CLOUD_TTS_VOICE?.trim() || 'en-US-Chirp3-HD-Aoede',
    },
    gemini: {
      apiKey: geminiKey,
      model: env.VITE_SHADOLO_GEMINI_MODEL?.trim() || 'gemini-2.5-flash-tts',
      voice: env.VITE_SHADOLO_GEMINI_VOICE?.trim() || 'Kore',
    },
    openaiCompat: {
      baseUrl: env.VITE_SHADOLO_OPENAI_BASE_URL?.trim() || 'https://api.siliconflow.cn/v1',
      apiKey: openaiKey,
      model: env.VITE_SHADOLO_OPENAI_MODEL?.trim() || 'FunAudioLLM/CosyVoice2-0.5B',
      voice: env.VITE_SHADOLO_OPENAI_VOICE?.trim() || 'FunAudioLLM/CosyVoice2-0.5B:alex',
    },
    asrProvider,
    asrCompat: {
      baseUrl: env.VITE_SHADOLO_ASR_BASE_URL?.trim() || 'https://api.siliconflow.cn/v1',
      apiKey: asrKey || openaiKey,
      model: env.VITE_SHADOLO_ASR_MODEL?.trim() || 'FunAudioLLM/SenseVoiceSmall',
      reuseTtsAuth,
    },
  };
}

export function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  const localEnv = getLocalEnvDefaults();
  const base: UserSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...localEnv,
    googleCloud: {
      ...DEFAULT_SETTINGS.googleCloud,
      ...(localEnv.googleCloud ?? {}),
    },
    gemini: {
      ...DEFAULT_SETTINGS.gemini,
      ...(localEnv.gemini ?? {}),
    },
    openaiCompat: {
      ...DEFAULT_SETTINGS.openaiCompat,
      ...(localEnv.openaiCompat ?? {}),
    },
    asrCompat: {
      ...DEFAULT_SETTINGS.asrCompat,
      ...(localEnv.asrCompat ?? {}),
    },
  };

  if (!raw) return base;

  const mergedGoogleCloudKey = raw.googleCloud?.apiKey?.trim()
    ? raw.googleCloud.apiKey
    : base.googleCloud.apiKey;
  const mergedGeminiKey = raw.gemini?.apiKey?.trim()
    ? raw.gemini.apiKey
    : base.gemini.apiKey;
  const mergedOpenaiKey = raw.openaiCompat?.apiKey?.trim()
    ? raw.openaiCompat.apiKey
    : base.openaiCompat.apiKey;

  const shouldPromoteGoogleCloudFromEnv =
    !raw.googleCloud?.apiKey?.trim() &&
    Boolean(localEnv.googleCloud?.apiKey) &&
    localEnv.ttsProvider === 'google-cloud';

  // Auto-promote to Gemini TTS on first load when .env.local introduces a Gemini key
  const shouldPromoteGeminiFromEnv =
    !shouldPromoteGoogleCloudFromEnv &&
    !raw.gemini?.apiKey?.trim() &&
    Boolean(localEnv.gemini?.apiKey) &&
    localEnv.ttsProvider === 'gemini';

  const shouldHydrateTtsFromEnv =
    !shouldPromoteGoogleCloudFromEnv &&
    !shouldPromoteGeminiFromEnv &&
    !raw.openaiCompat?.apiKey?.trim() &&
    raw.ttsProvider === 'web-speech' &&
    Boolean(localEnv.openaiCompat?.apiKey);

  const shouldHydrateAsrFromEnv =
    !raw.asrCompat?.apiKey?.trim() &&
    (!raw.asrProvider ||
      raw.asrProvider === 'browser' ||
      shouldPromoteGoogleCloudFromEnv ||
      shouldPromoteGeminiFromEnv) &&
    Boolean(localEnv.asrCompat?.apiKey || localEnv.openaiCompat?.apiKey);

  const resolvedTtsProvider = shouldPromoteGoogleCloudFromEnv
    ? 'google-cloud'
    : shouldPromoteGeminiFromEnv
      ? 'gemini'
      : shouldHydrateTtsFromEnv
        ? base.ttsProvider
        : (raw.ttsProvider ?? base.ttsProvider);

  const resolvedReuseTts =
    shouldPromoteGoogleCloudFromEnv || shouldPromoteGeminiFromEnv
      ? false
      : (raw.asrCompat?.reuseTtsAuth ?? base.asrCompat.reuseTtsAuth);

  return {
    ...base,
    ...raw,
    ttsProvider: resolvedTtsProvider,
    asrProvider: shouldHydrateAsrFromEnv ? base.asrProvider : (raw.asrProvider ?? base.asrProvider),
    googleCloud: {
      ...base.googleCloud,
      ...(raw.googleCloud ?? {}),
      apiKey: mergedGoogleCloudKey,
    },
    gemini: {
      ...base.gemini,
      ...(raw.gemini ?? {}),
      apiKey: mergedGeminiKey,
    },
    openaiCompat: {
      ...base.openaiCompat,
      ...(shouldHydrateTtsFromEnv ? {} : (raw.openaiCompat ?? {})),
      apiKey: mergedOpenaiKey,
    },
    asrCompat: {
      ...base.asrCompat,
      ...(shouldHydrateAsrFromEnv ? {} : (raw.asrCompat ?? {})),
      reuseTtsAuth: resolvedReuseTts,
      apiKey: raw.asrCompat?.apiKey?.trim() ? raw.asrCompat.apiKey : base.asrCompat.apiKey,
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

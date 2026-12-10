import type { LoopSetting, UiLocale, UserSettings } from '../../../core/types';

export type MainTab = 'practice' | 'queue' | 'vault';

export const SPEED_STEPS = [0.7, 0.85, 1.0, 1.15, 1.3];
export const LOOP_STEPS: LoopSetting[] = [1, 2, 3, 'infinite'];
export const LOCALE_STEPS: UiLocale[] = ['zh', 'en', 'bilingual'];
export const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

function openExtensionPage(path: string): void {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL) {
    void chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    return;
  }
  window.open(path, '_blank', 'noopener');
}

export function openBuiltInGuide(): void {
  openExtensionPage('/guide.html');
}

export function openMicSetupPage(): void {
  openExtensionPage('/mic-setup.html');
}

export function applyVoicePresetToSettings(
  current: UserSettings,
  model: string,
  voice: string,
): UserSettings {
  if (current.ttsProvider === 'google-cloud') {
    return {
      ...current,
      ttsProvider: 'google-cloud',
      googleCloud: { ...current.googleCloud, voice },
    };
  }
  if (current.ttsProvider === 'gemini') {
    return {
      ...current,
      ttsProvider: 'gemini',
      gemini: { ...current.gemini, model, voice },
    };
  }
  return {
    ...current,
    ttsProvider: 'openai-compat',
    openaiCompat: { ...current.openaiCompat, model, voice },
  };
}

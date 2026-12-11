import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/types';
import { loadSettings, saveSettings } from '../src/storage/settings';
import {
  getGeminiQuickVoiceOptions,
  getGoogleCloudQuickVoiceOptions,
  getQuickVoiceOptions,
  GOOGLE_CLOUD_VOICES,
  GEMINI_VOICES,
  SILICONFLOW_VOICES,
} from '../src/tts/voice-presets';

describe('settings persistence and zero env-key leakage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns clean defaults with empty BYOK API keys when storage is empty', async () => {
    const loaded = await loadSettings();
    expect(loaded.ttsProvider).toBe(DEFAULT_SETTINGS.ttsProvider);
    expect(loaded.uiPalette).toBe('mint');
    expect(loaded.googleCloud.apiKey).toBe('');
    expect(loaded.gemini.apiKey).toBe('');
    expect(loaded.openaiCompat.apiKey).toBe('');
    expect(loaded.asrCompat.apiKey).toBe('');
    expect(loaded.azure.apiKey).toBe('');
    expect(loaded.elevenlabs.apiKey).toBe('');
  });

  it('persists and deep-merges partial settings without losing nested defaults', async () => {
    await saveSettings({
      ...DEFAULT_SETTINGS,
      uiPalette: 'apricot',
      ttsProvider: 'google-cloud',
      googleCloud: { apiKey: 'user-entered-key', voice: 'en-GB-Chirp3-HD-Aoede' },
    });

    const loaded = await loadSettings();
    expect(loaded.uiPalette).toBe('apricot');
    expect(loaded.ttsProvider).toBe('google-cloud');
    expect(loaded.googleCloud.apiKey).toBe('user-entered-key');
    expect(loaded.googleCloud.voice).toBe('en-GB-Chirp3-HD-Aoede');
    expect(loaded.gemini.model).toBe(DEFAULT_SETTINGS.gemini.model);
  });

  it('backfills uiPalette to mint when loading legacy persisted settings without uiPalette', async () => {
    localStorage.setItem(
      'shadolo_user_settings_v1',
      JSON.stringify({ theme: 'dark', playbackRate: 0.85 }),
    );
    const loaded = await loadSettings();
    expect(loaded.uiPalette).toBe('mint');
    expect(loaded.uiSoundEffects).toBe(true);
    expect(loaded.theme).toBe('dark');
    expect(loaded.playbackRate).toBe(0.85);
  });

  it('recovers gracefully to clean defaults if localStorage contains corrupted JSON', async () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    localStorage.setItem('shadolo_user_settings_v1', '{not-valid-json');

    const loaded = await loadSettings();
    expect(loaded.ttsProvider).toBe(DEFAULT_SETTINGS.ttsProvider);
    expect(loaded.playbackRate).toBe(DEFAULT_SETTINGS.playbackRate);
    debugSpy.mockRestore();
  });
});

describe('voice presets voiceId mapping', () => {
  it('builds Google Cloud quick voice options using voiceId', () => {
    expect(GOOGLE_CLOUD_VOICES.map((v) => v.voiceId)).toEqual([
      'en-US-Chirp3-HD-Aoede',
      'en-US-Chirp3-HD-Puck',
      'en-US-Chirp3-HD-Charon',
      'en-US-Chirp3-HD-Kore',
      'en-US-Chirp3-HD-Zephyr',
      'en-US-Chirp3-HD-Fenrir',
      'en-GB-Chirp3-HD-Aoede',
      'en-US-Neural2-F',
    ]);
    const options = getGoogleCloudQuickVoiceOptions();
    expect(options.length).toBe(GOOGLE_CLOUD_VOICES.length);
    expect(options[0]?.voice).toBe(GOOGLE_CLOUD_VOICES[0].voiceId);
    expect(options[0]?.id).toBe(`google-cloud::${GOOGLE_CLOUD_VOICES[0].voiceId}`);
  });

  it('builds Gemini quick voice options using voiceId', () => {
    const options = getGeminiQuickVoiceOptions('gemini-2.5-flash-tts');
    expect(options.length).toBe(GEMINI_VOICES.length);
    expect(options[0]?.voice).toBe(GEMINI_VOICES[0].voiceId);
    expect(options[0]?.id).toBe(`gemini-2.5-flash-tts::${GEMINI_VOICES[0].voiceId}`);
  });

  it('builds SiliconFlow and OpenAI quick voice options using voiceId', () => {
    const sf = getQuickVoiceOptions('https://api.siliconflow.cn/v1', 'FunAudioLLM/CosyVoice2-0.5B');
    expect(sf.some((item) => item.voice.endsWith(`:${SILICONFLOW_VOICES[0].voiceId}`))).toBe(true);

    const openai = getQuickVoiceOptions('https://api.openai.com/v1', 'gpt-4o-mini-tts');
    expect(openai.some((item) => item.voice === 'alloy' && item.id === 'gpt-4o-mini-tts::alloy')).toBe(true);
  });
});

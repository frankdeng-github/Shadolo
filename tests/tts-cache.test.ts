import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type UserSettings } from '../src/core/types';
import { createShadoloDb, evictTtsCacheLru, putCachedTts } from '../src/storage/db';
import {
  resolveGeminiTtsEndpoint,
  resolveGoogleCloudVoiceForLang,
  synthesizeSentenceAudio,
  wrapPcm16ToWavBlob,
} from '../src/tts/providers';

const createdDbs: Array<ReturnType<typeof createShadoloDb>> = [];

afterEach(async () => {
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop()!;
    await instance.delete();
  }
});

function makeTestDb() {
  const instance = createShadoloDb(`shadolo_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  createdDbs.push(instance);
  return instance;
}

describe('Layered TTS Engine & IndexedDB Cache', () => {
  it('returns zero-config browser speech-synthesis when BYOK is not configured', async () => {
    const testDb = makeTestDb();
    const res = await synthesizeSentenceAudio(
      'Zero config works immediately.',
      'en-US',
      DEFAULT_SETTINGS,
      {},
      { database: testDb },
    );
    expect(res.audio.kind).toBe('speech-synthesis');
    expect(res.fromCache).toBe(false);
  });

  it('synthesizes via OpenAI-compatible BYOK once and serves second call from IndexedDB cache', async () => {
    const testDb = makeTestDb();
    const fakeBlob = new Blob([new Uint8Array(2048)], { type: 'audio/mpeg' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => fakeBlob,
    } as unknown as Response);

    const byokSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ttsProvider: 'openai-compat',
      openaiCompat: {
        baseUrl: 'http://localhost:8880/v1',
        apiKey: 'test-key',
        model: 'kokoro-v1',
        voice: 'af_bella',
      },
    };

    const first = await synthesizeSentenceAudio(
      'Audio caching eliminates repeat latency.',
      'en-US',
      byokSettings,
      {},
      {
        database: testDb,
        fetchImpl: fetchMock,
        decodeWaveform: async () => ({ durationMs: 2400, peaks: [0.3, 0.7, 0.5] }),
      },
    );

    expect(first.audio.kind).toBe('tts-blob');
    expect(first.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await synthesizeSentenceAudio(
      'Audio caching eliminates repeat latency.',
      'en-US',
      byokSettings,
      {},
      {
        database: testDb,
        fetchImpl: fetchMock,
      },
    );

    expect(second.audio.kind).toBe('tts-blob');
    expect(second.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back gracefully to speech-synthesis on BYOK network error', async () => {
    const testDb = makeTestDb();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () => 'Invalid API key',
    } as unknown as Response);

    const byokSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ttsProvider: 'openai-compat',
      openaiCompat: {
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'bad-key',
        model: 'gpt-4o-mini-tts',
        voice: 'alloy',
      },
    };

    const res = await synthesizeSentenceAudio(
      'Graceful degradation keeps practice going.',
      'en-US',
      byokSettings,
      { allowFallback: true },
      { database: testDb, fetchImpl: fetchMock },
    );

    expect(res.audio.kind).toBe('speech-synthesis');
    expect(res.fallbackReason).toContain('401');
  });

  it('evicts least-recently-used TTS clips when exceeding maxBytes', async () => {
    const testDb = makeTestDb();
    const makeBlob = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'audio/mpeg' });

    await putCachedTts(
      {
        cacheKey: 'k1',
        provider: 'openai-compat',
        voice: 'alloy',
        textHash: 'h1',
        blob: makeBlob(600),
        durationMs: 1000,
        peaks: [0.5],
      },
      2000,
      testDb,
    );
    await new Promise((r) => setTimeout(r, 5));
    await putCachedTts(
      {
        cacheKey: 'k2',
        provider: 'openai-compat',
        voice: 'alloy',
        textHash: 'h2',
        blob: makeBlob(600),
        durationMs: 1000,
        peaks: [0.5],
      },
      2000,
      testDb,
    );

    const evicted = await evictTtsCacheLru(800, testDb);
    expect(evicted).toBe(1);
    expect(await testDb.ttsCache.get('k1')).toBeUndefined();
    expect(await testDb.ttsCache.get('k2')).toBeDefined();
  });

  it('auto-routes Gemini Vertex Express (AQ.) vs AI Studio (AIza) keys and wraps 24kHz PCM into RIFF/WAVE', async () => {
    expect(resolveGeminiTtsEndpoint('AQ.dummy-vertex-key', 'gemini-2.5-flash-tts')).toContain(
      'https://aiplatform.googleapis.com/v1beta1/publishers/google/models/gemini-2.5-flash-tts:generateContent',
    );
    expect(resolveGeminiTtsEndpoint('AIzaDummyStudioKey', 'gemini-2.5-flash-preview-tts')).toContain(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
    );

    const wav = wrapPcm16ToWavBlob(new Uint8Array(480), 24000, 1);
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + 480);
    const header = new Uint8Array(await wav.arrayBuffer()).slice(0, 12);
    expect(String.fromCharCode(...header.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...header.slice(8, 12))).toBe('WAVE');

    const testDb = makeTestDb();
    const pcmB64 = btoa(String.fromCharCode(...new Uint8Array(64)));
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcmB64,
                  },
                },
              ],
            },
          },
        ],
      }),
    } as unknown as Response);

    const geminiSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ttsProvider: 'gemini',
      gemini: {
        apiKey: 'AQ.dummy-vertex-key',
        model: 'gemini-2.5-flash-tts',
        voice: 'Kore',
      },
    };

    const res = await synthesizeSentenceAudio(
      'Fix your life',
      'en-US',
      geminiSettings,
      {},
      {
        database: testDb,
        fetchImpl: fetchMock,
        decodeWaveform: async () => ({ durationMs: 1850, peaks: [0.4, 0.8] }),
      },
    );
    expect(res.audio.kind).toBe('tts-blob');
    expect(res.blob?.type).toBe('audio/wav');
    expect(res.blob?.size).toBe(44 + 64);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('aiplatform.googleapis.com/v1beta1');
  });

  it('synthesizes via Google Cloud TTS Chirp 3 HD using X-Goog-Api-Key and adapts EN/ZH/JA locales', async () => {
    expect(resolveGoogleCloudVoiceForLang('en-US-Chirp3-HD-Aoede', 'en-US')).toEqual({
      languageCode: 'en-US',
      name: 'en-US-Chirp3-HD-Aoede',
    });
    expect(resolveGoogleCloudVoiceForLang('en-GB-Chirp3-HD-Aoede', 'en-US')).toEqual({
      languageCode: 'en-GB',
      name: 'en-GB-Chirp3-HD-Aoede',
    });
    expect(resolveGoogleCloudVoiceForLang('en-US-Chirp3-HD-Puck', 'zh-CN')).toEqual({
      languageCode: 'cmn-CN',
      name: 'cmn-CN-Chirp3-HD-Puck',
    });
    expect(resolveGoogleCloudVoiceForLang('en-US-Chirp3-HD-Aoede', 'ja-JP')).toEqual({
      languageCode: 'ja-JP',
      name: 'ja-JP-Chirp3-HD-Aoede',
    });

    const testDb = makeTestDb();
    const mp3B64 = btoa('ID3FAKE_MP3_PAYLOAD');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ audioContent: mp3B64 }),
    } as unknown as Response);

    const gcpSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ttsProvider: 'google-cloud',
      googleCloud: {
        apiKey: 'AIzaDummyCloudTtsKey',
        voice: 'en-US-Chirp3-HD-Aoede',
      },
    };

    const res = await synthesizeSentenceAudio(
      'Build discipline the slow way',
      'en-US',
      gcpSettings,
      {},
      {
        database: testDb,
        fetchImpl: fetchMock,
        decodeWaveform: async () => ({ durationMs: 2100, peaks: [0.3, 0.9] }),
      },
    );

    expect(res.audio.kind).toBe('tts-blob');
    expect(res.blob?.type).toBe('audio/mpeg');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize');
    expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('AIzaDummyCloudTtsKey');
  });
});

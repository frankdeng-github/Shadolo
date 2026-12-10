import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type UserSettings } from '../src/core/types';
import { createShadoloDb, evictTtsCacheLru, putCachedTts } from '../src/storage/db';
import { synthesizeSentenceAudio } from '../src/tts/providers';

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
});

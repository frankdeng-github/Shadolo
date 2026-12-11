import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type MistakeWordEntry, type SavedCard, type UserSettings } from '../src/core/types';
import {
  clearAuthSession,
  computeAnnualSavingsPct,
  computeQuotaRatios,
  computeTrialDaysLeft,
  loadAuthState,
  saveAuthState,
  shouldShowTrialTimeline,
} from '../src/cloud/auth';
import { onCloudQuotaBlocked, ShadoloCloudClient } from '../src/cloud/client';
import { extractSafeSettingsPref, syncWithCloud } from '../src/cloud/sync';
import {
  createShadoloDb,
  deleteMistakeWord,
  deleteSessionProgress,
  getSessionProgressByUrl,
  listSessionProgress,
  upsertMistakeWord,
  upsertSavedCard,
  upsertSessionProgress,
} from '../src/storage/db';
import { createInitialSessionState, sessionReducer } from '../src/core/session-machine';
import {
  buildResumeTargetUrl,
  dedupeRecentSessions,
  normalizeSessionUrl,
} from '../src/core/session-resume';
import { synthesizeSentenceAudio } from '../src/tts/providers';
import { transcribeAudioViaApi } from '../src/audio/asr';

const createdDbs: Array<ReturnType<typeof createShadoloDb>> = [];

afterEach(async () => {
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop()!;
    await instance.delete();
  }
  await clearAuthSession();
  localStorage.clear();
});

function makeTestDb() {
  const instance = createShadoloDb(`shadolo_cloud_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  createdDbs.push(instance);
  return instance;
}

describe('Cloud Auth, Paywall Math, Quota Fallback & LWW Sync', () => {
  it('computes honest annual savings %, trial days left, and conditional trial timeline visibility', () => {
    expect(computeAnnualSavingsPct(49, 288)).toBe(51);
    expect(computeAnnualSavingsPct(6.99, 39.99)).toBe(52);

    const now = Date.now();
    const activeTrial = {
      userId: 'u1',
      plan: 'trial' as const,
      trialEligible: false,
      trialStartedAt: new Date(now - 2 * 86400_000).toISOString(),
      trialEndsAt: new Date(now + 5 * 86400_000).toISOString(),
      proExpiresAt: null,
      ttsCharsUsed: 16500,
      ttsCharsLimit: 20000,
      asrSecondsUsed: 600,
      asrSecondsLimit: 3600,
      quotaPeriodStart: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };

    expect(computeTrialDaysLeft(activeTrial, now)).toBe(5);
    expect(computeQuotaRatios(activeTrial)).toEqual({
      ttsPct: 83,
      asrPct: 17,
      isLow: true,
      isExhausted: false,
    });

    // Signed-out user -> eligible for trial timeline
    expect(
      shouldShowTrialTimeline({
        accessToken: null,
        refreshToken: null,
        profile: null,
        entitlement: null,
        installFingerprint: 'fp',
        lastSyncAtMs: 0,
        onboardingDismissed: false,
      }),
    ).toBe(true);

    // Expired free user -> must NOT show 7-day trial timeline (Stringers anti-backlash rule)
    expect(
      shouldShowTrialTimeline({
        accessToken: 'tok',
        refreshToken: 'ref',
        profile: { userId: 'u1', email: 'a@b.com', onboardingCompleted: true, preferredSource: 'youtube' },
        entitlement: { ...activeTrial, plan: 'free', ttsCharsLimit: 0, asrSecondsLimit: 0 },
        installFingerprint: 'fp',
        lastSyncAtMs: 0,
        onboardingDismissed: true,
      }),
    ).toBe(false);
  });

  it('extractSafeSettingsPref strictly strips all BYOK API keys before syncing', () => {
    const withKeys: UserSettings = {
      ...DEFAULT_SETTINGS,
      cloudVoiceAccent: 'uk',
      playbackRate: 0.85,
      googleCloud: { apiKey: 'SECRET_GCP_KEY', voice: 'en-US-Chirp3-HD-Aoede' },
      gemini: { apiKey: 'SECRET_GEMINI_KEY', model: 'gemini-2.5-flash-tts', voice: 'Kore' },
      openaiCompat: { baseUrl: 'https://api.openai.com/v1', apiKey: 'SECRET_OAI_KEY', model: 'm', voice: 'v' },
      azure: { region: 'eastus', apiKey: 'SECRET_AZURE_KEY', voice: 'v' },
      elevenlabs: { apiKey: 'SECRET_11_KEY', voiceId: 'v', modelId: 'm' },
      asrCompat: { baseUrl: 'https://x', apiKey: 'SECRET_ASR_KEY', model: 'm', reuseTtsAuth: false },
    };

    const safe = extractSafeSettingsPref(withKeys);
    const serialized = JSON.stringify(safe);
    expect(safe.cloudVoiceAccent).toBe('uk');
    expect(safe.playbackRate).toBe(0.85);
    expect(serialized).not.toContain('SECRET_');
    expect(serialized).not.toContain('apiKey');
  });

  it('routes shadolo-cloud TTS through gateway, caches locally, and emits quota fallback on 429', async () => {
    const testDb = makeTestDb();
    const auth = await loadAuthState();
    await saveAuthState({
      ...auth,
      accessToken: 'valid-access-token',
      refreshToken: 'valid-refresh-token',
      profile: { userId: 'u1', email: 'learner@example.com', onboardingCompleted: true, preferredSource: 'youtube' },
      entitlement: {
        userId: 'u1',
        plan: 'trial',
        trialEligible: false,
        trialStartedAt: new Date().toISOString(),
        trialEndsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
        proExpiresAt: null,
        ttsCharsUsed: 0,
        ttsCharsLimit: 20000,
        asrSecondsUsed: 0,
        asrSecondsLimit: 3600,
        quotaPeriodStart: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    const mp3Blob = new Blob([new Uint8Array(1024)], { type: 'audio/mpeg' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({
          'X-Shadolo-Cache': 'MISS',
          'X-Shadolo-Provider': 'azure',
          'X-Shadolo-Tts-Used': '40',
          'X-Shadolo-Tts-Limit': '20000',
        }),
        blob: async () => mp3Blob,
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        json: async () => ({
          error: 'QUOTA_EXCEEDED_TTS',
          message: 'TTS quota reached',
        }),
      } as unknown as Response);

    const cloudClient = new ShadoloCloudClient({
      baseUrl: 'https://api.shadolo.com',
      fetchImpl: fetchMock,
    });

    const cloudSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ttsProvider: 'shadolo-cloud',
      asrProvider: 'shadolo-cloud',
      cloudVoiceAccent: 'us',
      cloudVoiceTier: 'standard',
    };

    // 1st synthesis -> hits cloud gateway
    const first = await synthesizeSentenceAudio(
      'Cloud voice caches locally.',
      'en-US',
      cloudSettings,
      {},
      {
        database: testDb,
        cloudClient,
        decodeWaveform: async () => ({ durationMs: 1800, peaks: [0.4, 0.8] }),
      },
    );
    expect(first.audio.kind).toBe('tts-blob');
    expect(first.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Local entitlement updated from response headers
    expect((await loadAuthState()).entitlement?.ttsCharsUsed).toBe(40);

    // 2nd synthesis of same sentence -> served from IndexedDB cache with 0 network calls
    const cached = await synthesizeSentenceAudio(
      'Cloud voice caches locally.',
      'en-US',
      cloudSettings,
      {},
      { database: testDb, cloudClient },
    );
    expect(cached.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3rd synthesis of new sentence -> 429 QUOTA_EXCEEDED_TTS emits paywall event & falls back cleanly
    const quotaEvents: string[] = [];
    const unsub = onCloudQuotaBlocked((ev) => quotaEvents.push(ev.code));
    const fallback = await synthesizeSentenceAudio(
      'New sentence exceeding remaining quota.',
      'en-US',
      cloudSettings,
      { allowFallback: true },
      { database: testDb, cloudClient },
    );
    unsub();

    expect(fallback.audio.kind).toBe('speech-synthesis');
    expect(fallback.fallbackCode).toBe('QUOTA_EXCEEDED_TTS');
    expect(quotaEvents).toEqual(['QUOTA_EXCEEDED_TTS']);
  });

  it('transcribes audio through shadolo-cloud ASR gateway', async () => {
    const auth = await loadAuthState();
    await saveAuthState({
      ...auth,
      accessToken: 'asr-token',
      profile: { userId: 'u2', email: 'asr@example.com', onboardingCompleted: true, preferredSource: 'youtube' },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        text: 'Practice makes permanent.',
        provider: 'groq',
      }),
    } as unknown as Response);

    const cloudClient = new ShadoloCloudClient({
      baseUrl: 'https://api.shadolo.com',
      fetchImpl: fetchMock,
    });

    const text = await transcribeAudioViaApi(
      new Blob([new Uint8Array(256)], { type: 'audio/wav' }),
      { ...DEFAULT_SETTINGS, asrProvider: 'shadolo-cloud' },
      {
        cloudClient,
        durationSec: 5.2,
        lang: 'en-US',
        convertWav: async (blob) => ({ blob, filename: 'clip.wav' }),
      },
    );

    expect(text).toBe('Practice makes permanent.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.shadolo.com/v1/asr/transcribe');
  });

  it('syncs saved cards, mistake words, and deletion tombstones bidirectionally without uploading local recordingId', async () => {
    const testDb = makeTestDb();
    const auth = await loadAuthState();
    await saveAuthState({
      ...auth,
      accessToken: 'sync-token',
      profile: { userId: 'u3', email: 'sync@example.com', onboardingCompleted: true, preferredSource: 'youtube' },
      lastSyncAtMs: 0,
    });

    const card: SavedCard = {
      id: 'card-1',
      text: 'Shadowing builds rhythm.',
      lang: 'en-US',
      sourceKind: 'article',
      sourceUrl: 'https://example.com',
      sourceTitle: 'Example',
      audio: { kind: 'speech-synthesis', lang: 'en-US' },
      latestScore: 90,
      recordingId: 'local-blob-id-only',
      createdAt: 1000,
      updatedAt: 2000,
    };
    await upsertSavedCard(card, testDb);

    const word: MistakeWordEntry = {
      id: 'en:rhythm',
      word: 'rhythm',
      lang: 'en-US',
      status: 'active',
      source: 'auto',
      missCount: 2,
      correctStreak: 0,
      contextSentence: 'Shadowing builds rhythm.',
      sourceTitle: 'Example',
      sourceUrl: 'https://example.com',
      nextReviewAt: 5000,
      reviewStage: 1,
      createdAt: 1000,
      updatedAt: 1500,
    };
    await upsertMistakeWord(word, testDb);
    await deleteMistakeWord('en:rhythm', testDb, { deletedAtMs: 2500 });

    const pushedPayloads: unknown[] = [];
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/sync/pull')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            serverTimeMs: 3000,
            records: [
              {
                entityType: 'mistake_word',
                entityId: 'en:cadence',
                payload: {
                  ...word,
                  id: 'en:cadence',
                  word: 'cadence',
                  updatedAt: 2800,
                },
                updatedAtMs: 2800,
                deletedAtMs: null,
              },
            ],
          }),
        } as unknown as Response;
      }
      if (url.endsWith('/v1/sync/push')) {
        pushedPayloads.push(JSON.parse(String(init?.body || '{}')));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            accepted: 2,
            skipped: 0,
            serverTimeMs: 3100,
          }),
        } as unknown as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const cloudClient = new ShadoloCloudClient({
      baseUrl: 'https://api.shadolo.com',
      fetchImpl: fetchMock,
    });

    const summary = await syncWithCloud({ database: testDb, client: cloudClient });
    expect(summary).toEqual({ pulled: 1, pushed: 2, skipped: 0, serverTimeMs: 3100 });

    // Pulled remote mistake word now exists locally
    const pulledWord = await testDb.mistakeWords.get('en:cadence');
    expect(pulledWord?.word).toBe('cadence');

    // Verify pushed records stripped local-only recordingId and included deletion tombstone
    const pushBody = pushedPayloads[0] as { records: Array<{ entityType: string; entityId: string; payload: Record<string, unknown>; deletedAtMs: number | null }> };
    const pushedCard = pushBody.records.find((r) => r.entityType === 'saved_card' && r.entityId === 'card-1');
    expect(pushedCard).toBeDefined();
    expect(pushedCard?.payload.recordingId).toBeUndefined();

    const pushedTombstone = pushBody.records.find((r) => r.entityType === 'mistake_word' && r.entityId === 'en:rhythm');
    expect(pushedTombstone?.deletedAtMs).toBe(2500);
  });

  it('invokes globalThis.fetch without binding this to ShadoloCloudClient (prevents Chrome Illegal invocation)', async () => {
    const originalFetch = globalThis.fetch;
    let capturedThis: unknown = 'UNSET';
    globalThis.fetch = function (this: unknown) {
      capturedThis = this;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, expiresInSec: 600 }),
      } as unknown as Response);
    } as typeof fetch;

    try {
      const client = new ShadoloCloudClient({ baseUrl: 'http://127.0.0.1:8787' });
      const res = await client.sendEmailOtp('test@example.com');
      expect(res.ok).toBe(true);
      expect(capturedThis).toBe(globalThis);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('restores historical scoresByIndex on LOAD_SESSION and retrieves latest session progress by updatedAt', async () => {
    const testDb = makeTestDb();
    await upsertSessionProgress(
      {
        sessionId: 'sess_older',
        sourceKind: 'youtube',
        sourceUrl: 'https://www.youtube.com/watch?v=demo123',
        sourceTitle: 'Demo',
        lang: 'en-US',
        currentIndex: 5,
        totalUnits: 20,
        scoresByIndex: { 0: 88, 1: 92 },
        updatedAt: 1000,
      },
      testDb,
    );
    await upsertSessionProgress(
      {
        sessionId: 'sess_newer',
        sourceKind: 'youtube',
        sourceUrl: 'https://www.youtube.com/watch?v=demo123',
        sourceTitle: 'Demo',
        lang: 'en-US',
        currentIndex: 14,
        totalUnits: 20,
        scoresByIndex: { 10: 100, 11: 92, 13: 100, 14: 74 },
        updatedAt: 5000,
      },
      testDb,
    );

    const latest = await getSessionProgressByUrl('https://www.youtube.com/watch?v=demo123', testDb);
    expect(latest?.sessionId).toBe('sess_newer');
    expect(latest?.scoresByIndex).toEqual({ 10: 100, 11: 92, 13: 100, 14: 74 });

    const nextState = sessionReducer(createInitialSessionState(), {
      type: 'LOAD_SESSION',
      sessionId: latest!.sessionId,
      units: Array.from({ length: 20 }, (_, i) => ({
        id: `u_${i}`,
        sessionId: latest!.sessionId,
        index: i,
        text: `Sentence ${i}`,
        lang: 'en-US',
        sourceKind: 'youtube',
        sourceUrl: 'https://www.youtube.com/watch?v=demo123',
        sourceTitle: 'Demo',
        audio: { kind: 'speech-synthesis', lang: 'en-US' },
      })),
      startIndex: latest!.currentIndex,
      initialScoresByIndex: latest!.scoresByIndex,
    });
    expect(nextState.currentIndex).toBe(14);
    expect(nextState.scoresByIndex[10]).toBe(100);
    expect(nextState.scoresByIndex[14]).toBe(74);
  });

  it('preserves login session on transient 5xx refresh failure and only logs out on explicit 401', async () => {
    const base = await loadAuthState();
    await saveAuthState({
      ...base,
      accessToken: 'acc_keep',
      refreshToken: 'ref_keep',
      profile: { userId: 'u9', email: 'keep@example.com', onboardingCompleted: true, preferredSource: 'youtube' },
      onboardingDismissed: true,
    });

    const client500 = new ShadoloCloudClient({
      baseUrl: 'http://127.0.0.1:8787',
      fetchImpl: vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: 'GATEWAY_ERROR' }),
      } as unknown as Response),
    });

    expect(await client500.refreshSession('ref_keep')).toBeNull();
    const after500 = await loadAuthState();
    expect(after500.accessToken).toBe('acc_keep');
    expect(after500.profile?.email).toBe('keep@example.com');

    const client401 = new ShadoloCloudClient({
      baseUrl: 'http://127.0.0.1:8787',
      fetchImpl: vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'REFRESH_INVALID' }),
      } as unknown as Response),
    });

    expect(await client401.refreshSession('ref_keep')).toBeNull();
    const after401 = await loadAuthState();
    expect(after401.accessToken).toBeNull();
    expect(after401.profile).toBeNull();
  });

  it('normalizes YouTube/Netflix URLs, builds deep-link timestamps, and dedupes recent sessions', async () => {
    expect(normalizeSessionUrl('https://www.youtube.com/watch?v=abc123&t=112s&list=PL99')).toBe(
      'https://www.youtube.com/watch?v=abc123',
    );
    expect(normalizeSessionUrl('https://youtu.be/abc123?si=xyz')).toBe(
      'https://www.youtube.com/watch?v=abc123',
    );
    expect(normalizeSessionUrl('https://www.netflix.com/watch/80100172?trackId=14170286')).toBe(
      'https://www.netflix.com/watch/80100172',
    );
    expect(
      normalizeSessionUrl('https://www.bilibili.com/video/BV1xx411c7m9/?p=2&spm_id_from=333&t=45'),
    ).toBe('https://www.bilibili.com/video/BV1xx411c7m9?p=2');
    expect(
      normalizeSessionUrl('https://www.bilibili.com/video/BV1xx411c7m9/?p=1&vd_source=abc'),
    ).toBe('https://www.bilibili.com/video/BV1xx411c7m9');

    const ytSession = {
      sessionId: 's_yt_new',
      sourceKind: 'youtube' as const,
      sourceUrl: 'https://www.youtube.com/watch?v=abc123&t=40s',
      sourceTitle: 'Apartment Tour',
      lang: 'en-US',
      currentIndex: 20,
      totalUnits: 271,
      scoresByIndex: { 15: 91, 16: 100 },
      currentTimeMs: 112_400,
      updatedAt: 9000,
    };
    expect(buildResumeTargetUrl(ytSession)).toBe('https://www.youtube.com/watch?v=abc123&t=112s');
    expect(
      buildResumeTargetUrl({
        ...ytSession,
        sessionId: 's_bili',
        sourceKind: 'bilibili',
        sourceUrl: 'https://www.bilibili.com/video/BV1xx411c7m9?p=2&spm_id_from=333',
        currentTimeMs: 85_600,
      }),
    ).toBe('https://www.bilibili.com/video/BV1xx411c7m9?p=2&t=85');

    const deduped = dedupeRecentSessions(
      [
        { ...ytSession, sessionId: 's_yt_old', sourceUrl: 'https://www.youtube.com/watch?v=abc123', updatedAt: 5000 },
        ytSession,
        {
          sessionId: 's_art',
          sourceKind: 'article',
          sourceUrl: 'https://example.com/post?utm_source=x',
          sourceTitle: 'Post',
          lang: 'en-US',
          currentIndex: 2,
          totalUnits: 12,
          scoresByIndex: {},
          cachedTexts: ['A.', 'B.'],
          updatedAt: 7000,
        },
      ],
      4,
    );
    expect(deduped.map((r) => r.sessionId)).toEqual(['s_yt_new', 's_art']);

    // Verify DB lookup matches canonical YouTube URL regardless of transient query params
    const testDb = makeTestDb();
    await upsertSessionProgress(ytSession, testDb);
    const matched = await getSessionProgressByUrl('https://www.youtube.com/watch?v=abc123&t=200s&pp=ygU', testDb);
    expect(matched?.sessionId).toBe('s_yt_new');
    expect(matched?.currentIndex).toBe(20);
  });

  it('persists session deletion tombstones across cloud sync and prevents deleted recent sessions from resurrecting', async () => {
    const testDb = makeTestDb();
    const auth = await loadAuthState();
    await saveAuthState({
      ...auth,
      accessToken: 'sync-tok',
      lastSyncAtMs: 0,
      profile: { userId: 'u_sess', email: 's@example.com', onboardingCompleted: true, preferredSource: 'netflix' },
    });

    const oldSess = {
      sessionId: 'sess_nf_1',
      sourceKind: 'netflix' as const,
      sourceUrl: 'https://www.netflix.com/watch/80100172?trackId=1',
      sourceTitle: '利他主義者 · 第 2 集',
      lang: 'zh-TW',
      currentIndex: 5,
      totalUnits: 595,
      scoresByIndex: {},
      updatedAt: 5000,
    };
    const dupSess = {
      ...oldSess,
      sessionId: 'sess_nf_2',
      sourceUrl: 'https://www.netflix.com/watch/80100172?trackId=999',
      updatedAt: 6000,
    };
    await upsertSessionProgress(oldSess, testDb);
    await upsertSessionProgress(dupSess, testDb);

    // Deleting the visible session removes all duplicate sessionIds for the same canonical URL and records tombstones
    await deleteSessionProgress('sess_nf_2', testDb, { deletedAtMs: 10_000 });
    expect(await listSessionProgress(testDb)).toHaveLength(0);

    // Cloud still returns stale non-deleted copies during pull -> local tombstones must prevent resurrection
    // AND push those session tombstones back to the cloud
    const pushedBatches: Array<Array<{ entityType: string; entityId: string; deletedAtMs: number | null }>> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/v1/sync/pull')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            serverTimeMs: 11_000,
            records: [
              { entityType: 'session', entityId: 'sess_nf_1', payload: oldSess, updatedAtMs: 5000, deletedAtMs: null },
              { entityType: 'session', entityId: 'sess_nf_2', payload: dupSess, updatedAtMs: 6000, deletedAtMs: null },
            ],
          }),
        } as unknown as Response;
      }
      if (url.endsWith('/v1/sync/push')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          records: Array<{ entityType: string; entityId: string; deletedAtMs: number | null }>;
        };
        pushedBatches.push(body.records);
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, serverTimeMs: 12_000, accepted: body.records.length, skipped: 0 }),
        } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
    });

    const client = new ShadoloCloudClient({ baseUrl: 'https://api.shadolo.com', fetchImpl: fetchMock });
    await syncWithCloud({ database: testDb, client, includeSettingsPref: false });

    expect(await listSessionProgress(testDb)).toHaveLength(0);
    const flatPushed = pushedBatches.flat();
    expect(flatPushed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entityType: 'session', entityId: 'sess_nf_1', deletedAtMs: 10_000 }),
        expect.objectContaining({ entityType: 'session', entityId: 'sess_nf_2', deletedAtMs: 10_000 }),
      ]),
    );

    // Second device applying remote session tombstone removes its local copy
    const device2Db = makeTestDb();
    await upsertSessionProgress(dupSess, device2Db);
    await saveAuthState({
      ...(await loadAuthState()),
      lastSyncAtMs: 0,
    });
    const device2Fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/v1/sync/pull')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            serverTimeMs: 13_000,
            records: [
              { entityType: 'session', entityId: 'sess_nf_2', payload: {}, updatedAtMs: 10_000, deletedAtMs: 10_000 },
            ],
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, serverTimeMs: 13_000, accepted: 0, skipped: 0 }),
      } as unknown as Response;
    });
    const client2 = new ShadoloCloudClient({ baseUrl: 'https://api.shadolo.com', fetchImpl: device2Fetch });
    await syncWithCloud({ database: device2Db, client: client2, includeSettingsPref: false });
    expect(await listSessionProgress(device2Db)).toHaveLength(0);
  });
});

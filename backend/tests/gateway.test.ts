import { describe, expect, it, vi } from 'vitest';
import { createBackendApp, MemoryTtsCacheStore, runTrialReminderJob } from '../src/index';
import { InMemoryDataStore, SupabaseDataStore } from '../src/store';
import type { EmailSender, SpeechProviders } from '../src/providers';
import type { WorkerEnv } from '../src/types';

function makeTestHarness() {
  const store = new InMemoryDataStore();
  const cache = new MemoryTtsCacheStore();
  const sentOtps: Array<{ to: string; code: string }> = [];
  const sentReminders: Array<{ to: string; endsAt: string }> = [];

  const email: EmailSender = {
    async sendOtp(to, code) {
      sentOtps.push({ to, code });
    },
    async sendTrialReminder(to, endsAt) {
      sentReminders.push({ to, endsAt });
    },
  };

  const synthesizeSpy = vi.fn(async () => ({
    audio: new TextEncoder().encode('FAKE_MP3_BYTES').buffer,
    contentType: 'audio/mpeg',
    provider: 'azure',
    voice: 'en-US-AvaMultilingualNeural',
  }));

  const transcribeSpy = vi.fn(async () => ({
    text: 'Shadowing builds natural rhythm and confidence.',
    provider: 'groq',
  }));

  const speech: SpeechProviders = {
    synthesizeTts: synthesizeSpy,
    transcribeAsr: transcribeSpy,
  };

  const app = createBackendApp({
    store,
    cache,
    email,
    speech,
    otpGenerator: () => '482910',
  });

  const env: WorkerEnv = {
    APP_ENV: 'test',
    JWT_SECRET: 'super-secret-test-key-at-least-32-bytes-long',
    TRIAL_DAYS: '7',
    TRIAL_TTS_CHARS_LIMIT: '100',
    TRIAL_ASR_SECONDS_LIMIT: '20',
  };

  const req = async (path: string, init?: RequestInit): Promise<Response> =>
    await app.fetch(new Request(`https://api.shadolo.com${path}`, init), env);

  return { store, cache, sentOtps, sentReminders, synthesizeSpy, transcribeSpy, env, req };
}

interface GatewayJsonResponse {
  error?: string;
  provider?: string;
  accepted?: number;
  skipped?: number;
  entitlement?: {
    plan?: string;
    ttsCharsLimit?: number;
    asrSecondsUsed?: number;
    asrSecondsLimit?: number;
  };
  records?: Array<{ deletedAtMs?: number | null }>;
}

async function readJson<T = GatewayJsonResponse>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function loginAs(
  req: (path: string, init?: RequestInit) => Promise<Response>,
  emailAddr: string,
  installFingerprint = 'fp-device-001',
) {
  const sendRes = await req('/v1/auth/email/send-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: emailAddr }),
  });
  expect(sendRes.status).toBe(200);

  const verifyRes = await req('/v1/auth/email/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: emailAddr, code: '482910', installFingerprint }),
  });
  expect(verifyRes.status).toBe(200);
  return (await verifyRes.json()) as {
    accessToken: string;
    refreshToken: string;
    profile: { userId: string; email: string };
    entitlement: {
      plan: string;
      ttsCharsUsed: number;
      ttsCharsLimit: number;
      asrSecondsUsed: number;
      asrSecondsLimit: number;
    };
  };
}

describe('Shadolo Cloud Gateway', () => {
  it('blocks disposable emails and enforces 60s OTP resend cooldown', async () => {
    const { req, sentOtps } = makeTestHarness();

    const blocked = await req('/v1/auth/email/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'throwaway@mailinator.com' }),
    });
    expect(blocked.status).toBe(400);
    expect((await readJson(blocked)).error).toBe('DISPOSABLE_EMAIL_BLOCKED');

    const ok = await req('/v1/auth/email/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'learner@example.com' }),
    });
    expect(ok.status).toBe(200);
    expect(sentOtps).toEqual([{ to: 'learner@example.com', code: '482910' }]);

    const cooldown = await req('/v1/auth/email/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'learner@example.com' }),
    });
    expect(cooldown.status).toBe(429);
    expect((await readJson(cooldown)).error).toBe('OTP_COOLDOWN');
  });

  it('grants 7-day trial on first device signup and denies duplicate trial on same installFingerprint', async () => {
    const { req } = makeTestHarness();
    const first = await loginAs(req, 'alice@example.com', 'fp-same-machine');
    expect(first.entitlement.plan).toBe('trial');
    expect(first.entitlement.ttsCharsLimit).toBe(100);
    expect(first.entitlement.asrSecondsLimit).toBe(20);

    const second = await loginAs(req, 'alice-alt@example.com', 'fp-same-machine');
    expect(second.entitlement.plan).toBe('free');
    expect(second.entitlement.ttsCharsLimit).toBe(0);
  });

  it('caches TTS audio in R2 across users and enforces atomic TTS char quota', async () => {
    const { req, synthesizeSpy } = makeTestHarness();
    const alice = await loginAs(req, 'alice@example.com', 'fp-a');
    const bob = await loginAs(req, 'bob@example.com', 'fp-b');

    const sentence = 'Shadowing builds natural rhythm and confidence.'; // 47 chars
    const first = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${alice.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: sentence, lang: 'en-US', accent: 'us' }),
    });
    expect(first.status).toBe(200);
    expect(first.headers.get('X-Shadolo-Cache')).toBe('MISS');
    expect(first.headers.get('X-Shadolo-Tts-Used')).toBe(String(sentence.length));
    expect(synthesizeSpy).toHaveBeenCalledTimes(1);

    // Bob requests the exact same sentence -> R2 HIT, zero upstream call, zero extra quota burned
    const second = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bob.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: sentence, lang: 'en-US', accent: 'us' }),
    });
    expect(second.status).toBe(200);
    expect(second.headers.get('X-Shadolo-Cache')).toBe('HIT');
    expect(synthesizeSpy).toHaveBeenCalledTimes(1);

    // Alice tries a 70-char new sentence -> exceeds her 100-char limit (47 + 70 > 100)
    const overLimit = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${alice.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: 'This brand new sentence is intentionally longer than the remaining fifty three character budget.',
        lang: 'en-US',
      }),
    });
    expect(overLimit.status).toBe(429);
    expect((await readJson(overLimit)).error).toBe('QUOTA_EXCEEDED_TTS');
  });

  it('enforces ASR duration limit and atomic ASR seconds quota', async () => {
    const { req, transcribeSpy } = makeTestHarness();
    const user = await loginAs(req, 'asr@example.com', 'fp-asr');

    const makeForm = (durationSec: number) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(512)], { type: 'audio/wav' }), 'clip.wav');
      form.append('durationSec', String(durationSec));
      form.append('lang', 'en-US');
      return form;
    };

    // Single clip > 45s rejected
    const tooLong = await req('/v1/asr/transcribe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.accessToken}` },
      body: makeForm(60),
    });
    expect(tooLong.status).toBe(400);
    expect((await readJson(tooLong)).error).toBe('AUDIO_TOO_LONG');

    // Valid 12s clip passes
    const ok = await req('/v1/asr/transcribe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.accessToken}` },
      body: makeForm(12),
    });
    expect(ok.status).toBe(200);
    const okBody = await readJson(ok);
    expect(okBody.provider).toBe('groq');
    expect(okBody.entitlement?.asrSecondsUsed).toBe(12);
    expect(transcribeSpy).toHaveBeenCalledTimes(1);

    // Another 12s clip exceeds 20s limit
    const exceeded = await req('/v1/asr/transcribe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.accessToken}` },
      body: makeForm(12),
    });
    expect(exceeded.status).toBe(429);
    expect((await readJson(exceeded)).error).toBe('QUOTA_EXCEEDED_ASR');
  });

  it('redeems Pro activation code idempotently and unlocks Pro quota', async () => {
    const { req, store } = makeTestHarness();
    store.seedRedeemCode({
      code: 'SHADOLO-VIP-2026',
      plan: 'pro_annual',
      durationDays: 365,
      maxUses: 1,
      expiresAt: null,
    });

    const user = await loginAs(req, 'pro@example.com', 'fp-pro');
    const firstRedeem = await req('/v1/billing/redeem', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${user.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: 'shadolo-vip-2026' }),
    });
    expect(firstRedeem.status).toBe(200);
    const body = await readJson(firstRedeem);
    expect(body.entitlement?.plan).toBe('pro_annual');
    expect(body.entitlement?.ttsCharsLimit).toBe(200_000);
    expect(body.entitlement?.asrSecondsLimit).toBe(36_000);

    // Repeating same code by same user is safely rejected
    const dupRedeem = await req('/v1/billing/redeem', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${user.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: 'SHADOLO-VIP-2026' }),
    });
    expect(dupRedeem.status).toBe(400);
    expect((await readJson(dupRedeem)).error).toBe('ALREADY_REDEEMED');
  });

  it('merges lightweight sync records with LWW timestamps and preserves deletion tombstones', async () => {
    const { req } = makeTestHarness();
    const user = await loginAs(req, 'sync@example.com', 'fp-sync');
    const headers = {
      Authorization: `Bearer ${user.accessToken}`,
      'Content-Type': 'application/json',
    };

    const push1 = await req('/v1/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        records: [
          {
            entityType: 'mistake_word',
            entityId: 'en:rhythm',
            payload: { word: 'rhythm', missCount: 2 },
            updatedAtMs: 2000,
            deletedAtMs: null,
          },
        ],
      }),
    });
    expect((await readJson(push1)).accepted).toBe(1);

    // Stale write (updatedAtMs 1500 < 2000) should be skipped
    const pushStale = await req('/v1/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        records: [
          {
            entityType: 'mistake_word',
            entityId: 'en:rhythm',
            payload: { word: 'rhythm', missCount: 1 },
            updatedAtMs: 1500,
            deletedAtMs: null,
          },
        ],
      }),
    });
    expect((await readJson(pushStale)).skipped).toBe(1);

    // Newer delete tombstone wins
    await req('/v1/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        records: [
          {
            entityType: 'mistake_word',
            entityId: 'en:rhythm',
            payload: {},
            updatedAtMs: 3000,
            deletedAtMs: 3000,
          },
        ],
      }),
    });

    const pull = await req('/v1/sync/pull', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sinceMs: 2000 }),
    });
    const pulled = await readJson(pull);
    expect(pulled.records).toHaveLength(1);
    expect(pulled.records?.[0]?.deletedAtMs).toBe(3000);
  });

  it('sends honest Day-5 trial reminder email exactly once via scheduled job', async () => {
    const { req, store, env, sentReminders } = makeTestHarness();
    const user = await loginAs(req, 'day5@example.com', 'fp-day5');

    // Simulate Day 5 (36 hours left before trial ends)
    store.setEntitlementForTest(user.profile.userId, {
      trialEndsAt: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
    });

    const emailMock: EmailSender = {
      sendOtp: async () => {},
      sendTrialReminder: async (to, endsAt) => {
        sentReminders.push({ to, endsAt });
      },
    };

    const firstCount = await runTrialReminderJob(env, { store, email: emailMock });
    expect(firstCount).toBe(1);
    expect(sentReminders).toHaveLength(1);
    expect(sentReminders[0].to).toBe('day5@example.com');

    // Running cron again does not spam the user
    const secondCount = await runTrialReminderJob(env, { store, email: emailMock });
    expect(secondCount).toBe(0);
    expect(sentReminders).toHaveLength(1);
  });

  it('normalizes Supabase /rest/v1/ URLs and sends apikey-only headers for new sb_secret_ keys', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const store = new SupabaseDataStore(
      'https://example.supabase.co/rest/v1/',
      'sb_secret_dummy_test_key',
      fetchSpy as unknown as typeof fetch,
    );

    await store.getLatestOtp('learner@example.com');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://example.supabase.co/rest/v1/email_otp_codes?email=eq.learner%40example.com&order=created_at.desc&limit=1',
    );
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_secret_dummy_test_key');
    expect(headers.Authorization).toBeUndefined();
  });
});

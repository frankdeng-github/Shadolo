import { describe, expect, it, vi } from 'vitest';
import { createBackendApp, MemoryTtsCacheStore, runTrialReminderJob } from '../src/index';
import { InMemoryDataStore, SupabaseDataStore } from '../src/store';
import { createProductionSpeechProviders, type EmailSender, type SpeechProviders } from '../src/providers';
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

  it('rejects OTP replay attempts atomically and falls back to DB when OTP cache misses or is stale', async () => {
    const { req, store, env } = makeTestHarness();
    const first = await loginAs(req, 'replay@example.com', 'fp-replay');
    expect(first.accessToken).toBeTruthy();

    // Replaying the same already-consumed OTP must fail with 400 OTP_NOT_FOUND
    const replayRes = await req('/v1/auth/email/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'replay@example.com', code: '482910', installFingerprint: 'fp-replay' }),
    });
    expect(replayRes.status).toBe(400);
    expect((await readJson(replayRes)).error).toBe('OTP_NOT_FOUND');

    // Simulate a newer OTP issued by another Worker isolate directly in the DataStore
    const { sha256Hex } = await import('../src/crypto');
    const otherCode = '917352';
    const hash = await sha256Hex(`${env.JWT_SECRET}|replay@example.com|${otherCode}`);
    await store.createOtp('replay@example.com', hash, new Date(Date.now() + 600_000).toISOString());

    const crossIsolateRes = await req('/v1/auth/email/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'replay@example.com', code: otherCode, installFingerprint: 'fp-replay' }),
    });
    expect(crossIsolateRes.status).toBe(200);
  });

  it('uses warm OTP + prewarmed user cache to verify an existing user in 1 atomic Supabase PATCH', async () => {
    const { sha256Hex } = await import('../src/crypto');
    const secret = 'super-secret-test-key-at-least-32-bytes-long';
    const emailAddr = 'fast@example.com';
    const otpCode = '654321';
    const expectedHash = await sha256Hex(`${secret}|${emailAddr}|${otpCode}`);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 600_000).toISOString();

    const calls: Array<{ method: string; url: string }> = [];
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      calls.push({ method, url });

      if (url.includes('/rest/v1/email_otp_codes') && method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/email_otp_codes') && method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              id: 'otp-row-1',
              email: emailAddr,
              code_hash: expectedHash,
              expires_at: expiresIso,
              attempts: 0,
              consumed_at: null,
              created_at: nowIso,
            },
          ]),
          { status: 201 },
        );
      }
      if (url.includes('/rest/v1/email_otp_codes') && method === 'PATCH') {
        return new Response(JSON.stringify([{ id: 'otp-row-1' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/user_profiles')) {
        return new Response(
          JSON.stringify([
            {
              user_id: 'user-fast-1',
              email: emailAddr,
              install_fingerprint: 'fp-fast',
              onboarding_completed: true,
              preferred_source: 'youtube',
              created_at: nowIso,
              updated_at: nowIso,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/user_entitlements')) {
        return new Response(
          JSON.stringify([
            {
              user_id: 'user-fast-1',
              plan: 'trial',
              trial_eligible: false,
              trial_started_at: nowIso,
              trial_ends_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
              pro_expires_at: null,
              tts_chars_used: 120,
              tts_chars_limit: 20000,
              asr_seconds_used: 10,
              asr_seconds_limit: 3600,
              quota_period_start: nowIso,
              trial_reminder_sent: false,
              updated_at: nowIso,
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const supabaseStore = new SupabaseDataStore(
      'https://example.supabase.co',
      'sb_secret_test',
      fetchSpy as unknown as typeof fetch,
    );
    const app = createBackendApp({
      store: supabaseStore,
      cache: new MemoryTtsCacheStore(),
      email: { sendOtp: async () => {}, sendTrialReminder: async () => {} },
      otpGenerator: () => otpCode,
    });
    const env: WorkerEnv = { APP_ENV: 'production', JWT_SECRET: secret };

    const sendRes = await app.fetch(
      new Request('https://api.shadolo.com/v1/auth/email/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailAddr }),
      }),
      env,
    );
    expect(sendRes.status).toBe(200);
    // Wait a tick for the background pre-warm to finish
    await new Promise((r) => setTimeout(r, 20));

    calls.length = 0;
    const verifyRes = await app.fetch(
      new Request('https://api.shadolo.com/v1/auth/email/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailAddr, code: otpCode, installFingerprint: 'fp-fast' }),
      }),
      env,
    );
    expect(verifyRes.status).toBe(200);
    // Warm fast path should perform ONLY 1 authoritative Supabase call: conditional PATCH consumeOtp
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('PATCH');
    expect(calls[0].url).toContain('/rest/v1/email_otp_codes');
    expect(calls[0].url).toContain('consumed_at=is.null');
  });

  it('tracks authoritative check-in & speaking points and redeems them for extended Pro time', async () => {
    const { req } = makeTestHarness();
    const user = await loginAs(req, 'duolingo@example.com', 'fp-duo');
    const headers = {
      Authorization: `Bearer ${user.accessToken}`,
      'Content-Type': 'application/json',
    };
    const today = new Date().toISOString().slice(0, 10);

    // 1. Check in (+10 pts)
    const checkinRes = await req('/v1/rewards/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'checkin', date: today }),
    });
    expect(checkinRes.status).toBe(200);
    const checkinBody = (await checkinRes.json()) as {
      pointsDelta: number;
      state: { pointsBalance: number; streakDays: number; checkedInToday: boolean };
    };
    expect(checkinBody.pointsDelta).toBe(10);
    expect(checkinBody.state.streakDays).toBe(1);
    expect(checkinBody.state.checkedInToday).toBe(true);

    // 2. Speak 5 high-score sentences (5 * 8 = +40 pts -> 50 pts total)
    for (let i = 0; i < 5; i++) {
      const pRes = await req('/v1/rewards/event', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'practice', date: today, score: 92 }),
      });
      expect(pRes.status).toBe(200);
    }

    // 3. Claim 5-sentence goal chest (+20 pts -> 70 pts total)
    const goalRes = await req('/v1/rewards/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'claim_goal', date: today }),
    });
    expect(goalRes.status).toBe(200);
    const goalBody = (await goalRes.json()) as { state: { pointsBalance: number } };
    expect(goalBody.state.pointsBalance).toBe(70);

    // 4. Client cannot tamper with internal rewards ledger via /v1/sync/push
    const tamperRes = await req('/v1/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        records: [
          {
            entityType: 'settings_pref',
            entityId: '__shadolo_rewards_ledger__',
            payload: { pointsBalance: 999999 },
            updatedAtMs: Date.now(),
            deletedAtMs: null,
          },
        ],
      }),
    });
    expect(tamperRes.status).toBe(200);
    expect((await readJson(tamperRes)).accepted).toBe(0);

    // 5. Redeem 60 pts for 1-Day Pro Pass -> remaining 10 pts & upgraded Pro entitlement
    const redeemRes = await req('/v1/rewards/redeem', {
      method: 'POST',
      headers,
      body: JSON.stringify({ rewardId: 'pro_1d', date: today }),
    });
    expect(redeemRes.status).toBe(200);
    const redeemBody = (await redeemRes.json()) as {
      state: { pointsBalance: number };
      entitlement: { plan: string; proExpiresAt: string; ttsCharsLimit: number };
    };
    expect(redeemBody.state.pointsBalance).toBe(10);
    expect(redeemBody.entitlement.plan).toBe('pro_monthly');
    expect(redeemBody.entitlement.ttsCharsLimit).toBe(200_000);
    expect(Date.parse(redeemBody.entitlement.proExpiresAt)).toBeGreaterThan(Date.now());
  });

  it('aggregates live community check-in counts and streak/points leaderboards with privacy masking', async () => {
    const { req } = makeTestHarness();
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    const alice = await loginAs(req, 'alice.chen@example.com', 'fp-alice');
    const bob = await loginAs(req, 'bob.wang@example.com', 'fp-bob');

    const authHeaders = (token: string) => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });

    // Alice checked in yesterday and today (2d streak, 20 pts)
    await req('/v1/rewards/event', {
      method: 'POST',
      headers: authHeaders(alice.accessToken),
      body: JSON.stringify({ type: 'checkin', date: yesterday }),
    });
    await req('/v1/rewards/event', {
      method: 'POST',
      headers: authHeaders(alice.accessToken),
      body: JSON.stringify({ type: 'checkin', date: today }),
    });

    // Bob checked in today + completed 4 high-score takes (1d streak, 10 + 32 = 42 pts)
    await req('/v1/rewards/event', {
      method: 'POST',
      headers: authHeaders(bob.accessToken),
      body: JSON.stringify({ type: 'checkin', date: today }),
    });
    for (let i = 0; i < 4; i++) {
      await req('/v1/rewards/event', {
        method: 'POST',
        headers: authHeaders(bob.accessToken),
        body: JSON.stringify({ type: 'practice', date: today, score: 90 }),
      });
    }

    // Streak board: Alice (#1, 2d) ahead of Bob (#2, 1d); both checked in today
    const streakRes = await req(`/v1/rewards/leaderboard?date=${today}&board=streak`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bob.accessToken}` },
    });
    expect(streakRes.status).toBe(200);
    const streakText = await streakRes.text();
    // Raw email addresses must never leak in public/shared leaderboard payloads
    expect(streakText).not.toContain('alice.chen@example.com');
    expect(streakText).not.toContain('bob.wang@example.com');

    const streakBody = JSON.parse(streakText) as {
      leaderboard: {
        checkedInTodayCount: number;
        activeStreakersCount: number;
        totalRankedCount: number;
        myRank: number;
        myPercentile: number | null;
        nextTarget: { targetRank: number; streakGap: number } | null;
        topEntries: Array<{ rank: number; displayName: string; streakDays: number; isCurrentUser: boolean }>;
      };
    };
    expect(streakBody.leaderboard.checkedInTodayCount).toBe(2);
    expect(streakBody.leaderboard.activeStreakersCount).toBe(2);
    expect(streakBody.leaderboard.totalRankedCount).toBe(2);
    expect(streakBody.leaderboard.myRank).toBe(2);
    expect(streakBody.leaderboard.nextTarget?.targetRank).toBe(1);
    expect(streakBody.leaderboard.nextTarget?.streakGap).toBe(1);
    expect(streakBody.leaderboard.topEntries[0]?.displayName).toBe('al***en');
    expect(streakBody.leaderboard.topEntries[1]?.isCurrentUser).toBe(true);

    // Points board: Bob (#1, 42 pts) ahead of Alice (#2, 20 pts)
    const pointsRes = await req(`/v1/rewards/leaderboard?date=${today}&board=points`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bob.accessToken}` },
    });
    expect(pointsRes.status).toBe(200);
    const pointsBody = (await pointsRes.json()) as {
      leaderboard: { myRank: number; topEntries: Array<{ totalPointsEarned: number; isCurrentUser: boolean }> };
    };
    expect(pointsBody.leaderboard.myRank).toBe(1);
    expect(pointsBody.leaderboard.topEntries[0]?.isCurrentUser).toBe(true);
    expect(pointsBody.leaderboard.topEntries[0]?.totalPointsEarned).toBe(42);

    // Guest (unauthenticated) call still returns real community counts & top list
    const guestRes = await req(`/v1/rewards/leaderboard?date=${today}&board=streak`, { method: 'GET' });
    expect(guestRes.status).toBe(200);
    const guestBody = (await guestRes.json()) as {
      leaderboard: { checkedInTodayCount: number; myRank: number | null; topEntries: unknown[] };
    };
    expect(guestBody.leaderboard.checkedInTodayCount).toBe(2);
    expect(guestBody.leaderboard.myRank).toBeNull();
    expect(guestBody.leaderboard.topEntries).toHaveLength(2);

    // Cache invalidation: a 3rd learner checking in immediately increments checkedInTodayCount to 3
    const carol = await loginAs(req, 'carol.li@example.com', 'fp-carol');
    await req('/v1/rewards/event', {
      method: 'POST',
      headers: authHeaders(carol.accessToken),
      body: JSON.stringify({ type: 'checkin', date: today }),
    });
    const refreshedRes = await req(`/v1/rewards/leaderboard?date=${today}&board=streak`, { method: 'GET' });
    const refreshedBody = (await refreshedRes.json()) as { leaderboard: { checkedInTodayCount: number } };
    expect(refreshedBody.leaderboard.checkedInTodayCount).toBe(3);
  });

  it('supports remote billing toggle, free-mode cloud TTS/ASR limits, circuit breaker, and free-API-first TTS order', async () => {
    const { store, sentReminders, synthesizeSpy, env, req } = makeTestHarness();
    const bearerJson = (token: string) => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
    env.ADMIN_API_KEY = 'top-secret-admin-key-2026';

    // Admin endpoint rejects missing/wrong key
    const unauthAdmin = await req('/admin/api/overview', { method: 'GET' });
    expect(unauthAdmin.status).toBe(401);
    const adminHeaders = { 'Content-Type': 'application/json', 'X-Admin-Key': env.ADMIN_API_KEY };

    // GET /admin serves control panel HTML
    const uiRes = await req('/admin', { method: 'GET' });
    expect(uiRes.status).toBe(200);
    expect(await uiRes.text()).toContain('Shadolo 远程控制台');

    // Create a user on 'free' plan (simulating duplicate fingerprint or expired trial)
    const user = await loginAs(req, 'freebie@example.com', 'fp-free-1');
    store.setEntitlementForTest(user.profile.userId, {
      plan: 'free',
      ttsCharsLimit: 0,
      asrSecondsLimit: 0,
      trialEndsAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    });

    // While billingEnabled=true (test default), free user is blocked with 402
    const blockedTts = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: bearerJson(user.accessToken),
      body: JSON.stringify({ text: 'Hello free world', lang: 'en-US', tier: 'hd' }),
    });
    expect(blockedTts.status).toBe(402);

    // Switch to Free Open Beta via Admin API with tight anti-abuse cap (30 chars TTS, 10s ASR)
    const cfgPatchRes = await req('/admin/api/config', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        billingEnabled: false,
        cloudSpeechEnabled: true,
        freeApiFirst: true,
        freeTtsCharsLimit: 30,
        freeAsrSecondsLimit: 10,
        noticeBanner: '公测免费开放中',
      }),
    });
    expect(cfgPatchRes.status).toBe(200);

    // Public /v1/config reflects updated toggle
    const pubCfgRes = await req('/v1/config', { method: 'GET' });
    expect(pubCfgRes.status).toBe(200);
    const pubCfg = (await pubCfgRes.json()) as { config: { billingEnabled: boolean; noticeBanner: string } };
    expect(pubCfg.config.billingEnabled).toBe(false);
    expect(pubCfg.config.noticeBanner).toBe('公测免费开放中');

    // Free user can now synthesize TTS and HD request is downgraded to standard with freeApiFirst=true
    const okTts = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: bearerJson(user.accessToken),
      body: JSON.stringify({ text: '12345678901234567890', lang: 'en-US', tier: 'hd' }),
    });
    expect(okTts.status).toBe(200);
    expect(synthesizeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ tier: 'standard', freeApiFirst: true }),
    );

    // Anti-abuse free limit (30 chars) blocks the next 20-char request with 429
    const overFreeTts = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: bearerJson(user.accessToken),
      body: JSON.stringify({ text: 'ABCDEFGHIJKLMNOPQRST', lang: 'en-US' }),
    });
    expect(overFreeTts.status).toBe(429);
    expect((await readJson(overFreeTts)).error).toBe('QUOTA_EXCEEDED_TTS');

    // Trial reminder cron skips sending billing reminder emails while billingEnabled=false
    store.setEntitlementForTest(user.profile.userId, {
      plan: 'trial',
      trialEndsAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      trialReminderSent: false,
    });
    const reminderCount = await runTrialReminderJob(env, { store });
    expect(reminderCount).toBe(0);
    expect(sentReminders).toHaveLength(0);

    // Emergency circuit breaker: turning cloudSpeechEnabled=false returns 503 immediately
    await req('/admin/api/config', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ cloudSpeechEnabled: false }),
    });
    const breakerRes = await req('/v1/tts/synthesize', {
      method: 'POST',
      headers: bearerJson(user.accessToken),
      body: JSON.stringify({ text: 'short', lang: 'en-US' }),
    });
    expect(breakerRes.status).toBe(503);
    expect((await readJson(breakerRes)).error).toBe('CLOUD_SPEECH_DISABLED');

    // Verify real provider ordering prefers Azure (free tier) -> SiliconFlow -> Google when freeApiFirst=true
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('siliconflow.cn')) {
        return new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 });
      }
      return new Response('down', { status: 503 });
    }) as unknown as typeof fetch;
    const prodProviders = createProductionSpeechProviders(
      {
        JWT_SECRET: 'x',
        GOOGLE_CLOUD_TTS_KEY: 'g-key',
        AZURE_SPEECH_KEY: 'a-key',
        AZURE_SPEECH_REGION: 'eastasia',
        SILICONFLOW_API_KEY: 'sf-key',
      },
      mockFetch,
    );
    const out = await prodProviders.synthesizeTts({
      text: 'hello',
      lang: 'en-US',
      tier: 'hd',
      freeApiFirst: true,
    });
    expect(out.provider).toBe('siliconflow');
    expect(calledUrls[0]).toContain('tts.speech.microsoft.com');
    expect(calledUrls[1]).toContain('api.siliconflow.cn');
  });

  it('allows admin to disable/re-enable accounts immediately, grant Pro days, reset usage, and manage redeem codes', async () => {
    const { env, req } = makeTestHarness();
    env.ADMIN_API_KEY = 'admin-secret-xyz';
    const adminHeaders = { 'Content-Type': 'application/json', 'X-Admin-Key': env.ADMIN_API_KEY };

    const user = await loginAs(req, 'target.user@example.com', 'fp-target');

    // List users via Admin API
    const listRes = await req('/admin/api/users?q=target.user', { method: 'GET', headers: adminHeaders });
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { users: Array<{ profile: { userId: string } }> };
    expect(listData.users).toHaveLength(1);

    // Disable user -> existing access token & refresh token immediately blocked with 403 ACCOUNT_DISABLED
    const banRes = await req(`/admin/api/users/${user.profile.userId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ isDisabled: true, adminNote: 'Abuse test' }),
    });
    expect(banRes.status).toBe(200);

    const meWhileBanned = await req('/v1/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    expect(meWhileBanned.status).toBe(403);
    expect((await readJson(meWhileBanned)).error).toBe('ACCOUNT_DISABLED');

    const refreshWhileBanned = await req('/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: user.refreshToken }),
    });
    expect(refreshWhileBanned.status).toBe(403);

    // Unban + grant 30 Pro days + reset usage
    const unbanRes = await req(`/admin/api/users/${user.profile.userId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ isDisabled: false, grantDays: 30, resetUsage: true }),
    });
    expect(unbanRes.status).toBe(200);
    const unbanBody = await readJson(unbanRes);
    expect(unbanBody.entitlement?.plan).toBe('pro_monthly');

    const meRestored = await req('/v1/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    expect(meRestored.status).toBe(200);

    // Admin creates & deletes redeem codes
    const createCodeRes = await req('/admin/api/redeem-codes', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ code: 'LAUNCH-2026', plan: 'pro_annual', durationDays: 365, maxUses: 5, note: 'Launch promo' }),
    });
    expect(createCodeRes.status).toBe(201);

    const codesRes = await req('/admin/api/redeem-codes', { method: 'GET', headers: adminHeaders });
    const codesData = (await codesRes.json()) as { codes: Array<{ code: string }> };
    expect(codesData.codes.some((c) => c.code === 'LAUNCH-2026')).toBe(true);

    const redeemRes = await req('/v1/billing/redeem', {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'LAUNCH-2026' }),
    });
    expect(redeemRes.status).toBe(200);
    expect((await readJson(redeemRes)).entitlement?.plan).toBe('pro_annual');

    const delCodeRes = await req('/admin/api/redeem-codes/LAUNCH-2026', {
      method: 'DELETE',
      headers: adminHeaders,
    });
    expect(delCodeRes.status).toBe(200);
  });
});

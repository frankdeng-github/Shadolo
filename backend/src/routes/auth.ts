import {
  isDisposableEmail,
  isValidEmail,
  normalizeEmail,
  sha256Hex,
  signJwt,
  timingSafeEqualStr,
  verifyJwt,
} from '../crypto';
import type { EmailSender, SpeechProviders } from '../providers';
import type { DataStore, TtsCacheStore, WorkerEnv } from '../types';
import type { BackendApp, EntitlementWarmCache, RequireAuthMiddleware } from '../cache';

export interface ResolvedGatewayDeps {
  store: DataStore;
  cache: TtsCacheStore;
  speech: SpeechProviders;
  email: EmailSender;
  otpGenerator: () => string;
}

export type ResolveDepsFn = (env: WorkerEnv) => ResolvedGatewayDeps;

function getTrialPolicy(env: WorkerEnv) {
  const days = Number(env.TRIAL_DAYS || '7');
  const ttsCharsLimit = Number(env.TRIAL_TTS_CHARS_LIMIT || '20000');
  const asrSecondsLimit = Number(env.TRIAL_ASR_SECONDS_LIMIT || '3600');
  return {
    days: Number.isFinite(days) && days > 0 ? days : 7,
    ttsCharsLimit: Number.isFinite(ttsCharsLimit) && ttsCharsLimit >= 0 ? ttsCharsLimit : 20000,
    asrSecondsLimit: Number.isFinite(asrSecondsLimit) && asrSecondsLimit >= 0 ? asrSecondsLimit : 3600,
  };
}

async function issueSessionTokens(userId: string, email: string, secret: string) {
  const [accessToken, refreshToken] = await Promise.all([
    signJwt({ sub: userId, email, typ: 'access' }, secret, 7 * 86400),
    signJwt({ sub: userId, email, typ: 'refresh' }, secret, 90 * 86400),
  ]);
  return { accessToken, refreshToken };
}

export function registerAuthRoutes(
  app: BackendApp,
  requireAuth: RequireAuthMiddleware,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
): void {
  app.post('/v1/auth/email/send-otp', async (c) => {
    const { store, email: emailSender, otpGenerator } = resolveDeps(c.env);
    const body = (await c.req.json().catch(() => ({}))) as { email?: string };
    const normalized = normalizeEmail(body.email || '');

    if (!isValidEmail(normalized)) {
      return c.json({ error: 'INVALID_EMAIL', message: '请输入有效的邮箱地址。' }, 400);
    }
    if (isDisposableEmail(normalized)) {
      return c.json(
        { error: 'DISPOSABLE_EMAIL_BLOCKED', message: '暂不支持一次性临时邮箱，请使用常用邮箱登录。' },
        400,
      );
    }

    const latest = await store.getLatestOtp(normalized);
    if (latest) {
      const elapsedMs = Date.now() - Date.parse(latest.createdAt);
      if (elapsedMs < 60_000) {
        const retryAfterSec = Math.ceil((60_000 - elapsedMs) / 1000);
        return c.json(
          { error: 'OTP_COOLDOWN', message: `发送过于频繁，请 ${retryAfterSec} 秒后再试。`, retryAfterSec },
          429,
        );
      }
    }

    const code = otpGenerator();
    const codeHash = await sha256Hex(`${c.env.JWT_SECRET}|${normalized}|${code}`);
    const expiresAtIso = new Date(Date.now() + 10 * 60_000).toISOString();

    await store.createOtp(normalized, codeHash, expiresAtIso);
    await emailSender.sendOtp(normalized, code);
    return c.json({ ok: true, expiresInSec: 600 });
  });

  app.post('/v1/auth/email/verify-otp', async (c) => {
    const { store } = resolveDeps(c.env);
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      code?: string;
      installFingerprint?: string;
    };
    const normalized = normalizeEmail(body.email || '');
    const code = (body.code || '').replace(/\s+/g, '');

    if (!isValidEmail(normalized) || !/^\d{6}$/.test(code)) {
      return c.json({ error: 'INVALID_OTP_FORMAT', message: '请输入 6 位数字验证码。' }, 400);
    }

    const challenge = await store.getLatestOtp(normalized);
    if (!challenge || challenge.consumedAt) {
      return c.json({ error: 'OTP_NOT_FOUND', message: '验证码无效或已使用，请重新发送。' }, 400);
    }
    if (Date.parse(challenge.expiresAt) <= Date.now()) {
      return c.json({ error: 'OTP_EXPIRED', message: '验证码已过期，请重新发送。' }, 400);
    }
    if (challenge.attempts >= 5) {
      return c.json({ error: 'OTP_TOO_MANY_ATTEMPTS', message: '尝试次数过多，请重新获取验证码。' }, 429);
    }

    const expectedHash = await sha256Hex(`${c.env.JWT_SECRET}|${normalized}|${code}`);
    if (!timingSafeEqualStr(challenge.codeHash, expectedHash)) {
      await store.incrementOtpAttempts(challenge.id);
      return c.json({ error: 'OTP_MISMATCH', message: '验证码不正确，请检查后重试。' }, 400);
    }

    await store.consumeOtp(challenge.id);
    const fingerprint = body.installFingerprint?.trim().slice(0, 128) || null;
    const { profile, entitlement, isNewUser } = await store.findOrCreateUserByEmail(
      normalized,
      fingerprint,
      getTrialPolicy(c.env),
    );
    const tokens = await issueSessionTokens(profile.userId, profile.email, c.env.JWT_SECRET);
    warmCache.set(entitlement);

    return c.json({ ok: true, isNewUser, ...tokens, profile, entitlement });
  });

  app.post('/v1/auth/refresh', async (c) => {
    const { store } = resolveDeps(c.env);
    const body = (await c.req.json().catch(() => ({}))) as { refreshToken?: string };
    const payload = await verifyJwt(body.refreshToken?.trim() || '', c.env.JWT_SECRET, 'refresh');
    if (!payload) {
      return c.json({ error: 'REFRESH_INVALID', message: '登录已过期，请重新登录。' }, 401);
    }
    const found = await store.getProfileAndEntitlement(payload.sub);
    if (!found) {
      return c.json({ error: 'USER_NOT_FOUND', message: '账号不存在。' }, 401);
    }
    const tokens = await issueSessionTokens(found.profile.userId, found.profile.email, c.env.JWT_SECRET);
    return c.json({ ok: true, ...tokens, profile: found.profile, entitlement: found.entitlement });
  });

  app.get('/v1/me', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const found = await store.getProfileAndEntitlement(session.sub);
    if (!found) return c.json({ error: 'USER_NOT_FOUND' }, 404);
    warmCache.set(found.entitlement);
    return c.json({ ok: true, profile: found.profile, entitlement: found.entitlement });
  });

  app.patch('/v1/me', requireAuth, async (c) => {
    const { store } = resolveDeps(c.env);
    const session = c.get('session')!;
    const body = (await c.req.json().catch(() => ({}))) as {
      onboardingCompleted?: boolean;
      preferredSource?: string;
    };
    await store.updateProfile(session.sub, {
      onboardingCompleted: body.onboardingCompleted,
      preferredSource: body.preferredSource,
    });
    const found = await store.getProfileAndEntitlement(session.sub);
    return c.json({ ok: true, profile: found?.profile, entitlement: found?.entitlement });
  });
}

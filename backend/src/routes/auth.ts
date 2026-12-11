import type { Context } from 'hono';
import {
  isDisposableEmail,
  isValidEmail,
  normalizeEmail,
  sha256Hex,
  signJwt,
  timingSafeEqualStr,
  verifyJwt,
  type SessionJwtPayload,
} from '../crypto';
import type { EmailSender, SpeechProviders } from '../providers';
import type {
  AppRuntimeConfig,
  DataStore,
  EntitlementRecord,
  OtpChallengeRecord,
  TtsCacheStore,
  WorkerEnv,
} from '../types';
import {
  buildDefaultRuntimeConfig,
  runInBackground,
  type AccountDisabledCache,
  type AuthWarmCache,
  type BackendApp,
  type EntitlementWarmCache,
  type RequireAuthMiddleware,
  type RuntimeConfigWarmCache,
} from '../cache';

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

type RouteContext = Context<{
  Bindings: WorkerEnv;
  Variables: { session?: SessionJwtPayload };
}>;

function computeCooldownRetrySec(createdAtIso: string, nowMs = Date.now()): number {
  const elapsedMs = nowMs - Date.parse(createdAtIso);
  if (elapsedMs < 60_000) {
    return Math.max(1, Math.ceil((60_000 - elapsedMs) / 1000));
  }
  return 0;
}

async function getEffectiveRuntimeConfig(
  env: WorkerEnv,
  store: DataStore,
  configCache: RuntimeConfigWarmCache,
): Promise<AppRuntimeConfig> {
  if (env.APP_ENV !== 'test') {
    const cached = configCache.get();
    if (cached) return cached.config;
  }
  const { config, persistedInDb } = await store.getRuntimeConfig(buildDefaultRuntimeConfig(env));
  if (env.APP_ENV !== 'test') {
    configCache.set(config, persistedInDb);
  }
  return config;
}

function presentEntitlementForClient(
  ent: EntitlementRecord,
  config: AppRuntimeConfig,
): EntitlementRecord {
  if (config.billingEnabled) return ent;
  return {
    ...ent,
    ttsCharsLimit: Math.max(ent.ttsCharsLimit, config.freeTtsCharsLimit),
    asrSecondsLimit: Math.max(ent.asrSecondsLimit, config.freeAsrSecondsLimit),
  };
}

async function handleSendOtp(
  c: RouteContext,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
  configCache: RuntimeConfigWarmCache,
  disabledCache: AccountDisabledCache,
) {
  const t0 = Date.now();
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

  const warmExisting = authWarmCache.getUserByEmail(normalized);
  if (warmExisting?.kind === 'existing' && warmExisting.profile.isDisabled) {
    disabledCache.set(warmExisting.profile.userId, true);
    return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
  }

  const cachedOtp = authWarmCache.getOtp(normalized);
  if (cachedOtp) {
    const retryAfterSec = computeCooldownRetrySec(cachedOtp.createdAt);
    if (retryAfterSec > 0) {
      return c.json(
        { error: 'OTP_COOLDOWN', message: `发送过于频繁，请 ${retryAfterSec} 秒后再试。`, retryAfterSec },
        429,
      );
    }
  }

  const latest = await store.getLatestOtp(normalized);
  if (latest) {
    const retryAfterSec = computeCooldownRetrySec(latest.createdAt);
    if (retryAfterSec > 0) {
      authWarmCache.setOtp(latest);
      return c.json(
        { error: 'OTP_COOLDOWN', message: `发送过于频繁，请 ${retryAfterSec} 秒后再试。`, retryAfterSec },
        429,
      );
    }
  }

  const code = otpGenerator();
  const codeHash = await sha256Hex(`${c.env.JWT_SECRET}|${normalized}|${code}`);
  const expiresAtIso = new Date(Date.now() + 10 * 60_000).toISOString();

  // Persist OTP record and send Resend email in parallel to hide DB write RTT behind email provider RTT.
  const [createdOtp] = await Promise.all([
    store.createOtp(normalized, codeHash, expiresAtIso),
    emailSender.sendOtp(normalized, code),
  ]);
  authWarmCache.setOtp(createdOtp);

  // Pre-warm user profile/entitlement and runtime config while the user opens their mailbox.
  if (!authWarmCache.getUserByEmail(normalized)) {
    runInBackground(
      c,
      store.findExistingUserByEmail(normalized).then((found) => {
        authWarmCache.setUserByEmail(normalized, found);
        if (found) warmCache.set(found.entitlement);
      }),
    );
  }
  if (c.env?.APP_ENV !== 'test' && !configCache.get()) {
    runInBackground(
      c,
      store.getRuntimeConfig(buildDefaultRuntimeConfig(c.env)).then((res) => {
        configCache.set(res.config, res.persistedInDb);
      }),
    );
  }

  c.header('Server-Timing', `send-otp;dur=${Date.now() - t0}`);
  return c.json({ ok: true, expiresInSec: 600 });
}

function isWarmOtpMatch(cached: OtpChallengeRecord | null, expectedHash: string, nowMs: number): cached is OtpChallengeRecord {
  return Boolean(
    cached &&
      cached.id &&
      !cached.consumedAt &&
      Date.parse(cached.expiresAt) > nowMs &&
      cached.attempts < 5 &&
      timingSafeEqualStr(cached.codeHash, expectedHash),
  );
}

async function resolveAuthoritativeOtpChallenge(
  c: RouteContext,
  store: DataStore,
  authWarmCache: AuthWarmCache,
  normalized: string,
  expectedHash: string,
): Promise<{ challenge: OtpChallengeRecord; warmHit: boolean } | Response> {
  const nowMs = Date.now();
  const cachedOtp = authWarmCache.getOtp(normalized);
  if (isWarmOtpMatch(cachedOtp, expectedHash, nowMs)) {
    return { challenge: cachedOtp, warmHit: true };
  }

  const challenge = await store.getLatestOtp(normalized);
  if (!challenge || challenge.consumedAt) {
    authWarmCache.deleteOtp(normalized);
    return c.json({ error: 'OTP_NOT_FOUND', message: '验证码无效或已使用，请重新发送。' }, 400);
  }
  if (Date.parse(challenge.expiresAt) <= nowMs) {
    authWarmCache.deleteOtp(normalized);
    return c.json({ error: 'OTP_EXPIRED', message: '验证码已过期，请重新发送。' }, 400);
  }
  if (challenge.attempts >= 5) {
    authWarmCache.setOtp(challenge);
    return c.json({ error: 'OTP_TOO_MANY_ATTEMPTS', message: '尝试次数过多，请重新获取验证码。' }, 429);
  }
  if (!timingSafeEqualStr(challenge.codeHash, expectedHash)) {
    const nextAttempts = await store.incrementOtpAttempts(challenge.id);
    authWarmCache.setOtp({ ...challenge, attempts: nextAttempts });
    return c.json({ error: 'OTP_MISMATCH', message: '验证码不正确，请检查后重试。' }, 400);
  }
  return { challenge, warmHit: false };
}

async function handleVerifyOtp(
  c: RouteContext,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
  configCache: RuntimeConfigWarmCache,
  disabledCache: AccountDisabledCache,
) {
  const t0 = Date.now();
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

  const expectedHash = await sha256Hex(`${c.env.JWT_SECRET}|${normalized}|${code}`);
  const resolved = await resolveAuthoritativeOtpChallenge(c, store, authWarmCache, normalized, expectedHash);
  if (resolved instanceof Response) return resolved;

  const { challenge, warmHit } = resolved;
  const fingerprint = body.installFingerprint?.trim().slice(0, 128) || null;
  const warmUser = authWarmCache.getUserByEmail(normalized);

  if (warmUser?.kind === 'existing') {
    if (warmUser.profile.isDisabled) {
      disabledCache.set(warmUser.profile.userId, true);
      return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
    }
    const runtimeConfig = configCache.get()?.config ?? buildDefaultRuntimeConfig(c.env);
    const [consumed, tokens] = await Promise.all([
      store.consumeOtp(challenge.id),
      issueSessionTokens(warmUser.profile.userId, warmUser.profile.email, c.env.JWT_SECRET),
    ]);
    if (!consumed) {
      authWarmCache.deleteOtp(normalized);
      return c.json({ error: 'OTP_NOT_FOUND', message: '验证码无效或已使用，请重新发送。' }, 400);
    }
    authWarmCache.markOtpConsumed(normalized, challenge.id);
    disabledCache.set(warmUser.profile.userId, false);
    warmCache.set(warmUser.entitlement);
    c.header('Server-Timing', `verify-otp;dur=${Date.now() - t0};desc="${warmHit ? 'warm-fast' : 'db-otp-warm-user'}"`);
    return c.json({
      ok: true,
      isNewUser: false,
      ...tokens,
      profile: warmUser.profile,
      entitlement: presentEntitlementForClient(warmUser.entitlement, runtimeConfig),
      runtimeConfig,
    });
  }

  const [consumed, userResult, runtimeConfig] = await Promise.all([
    store.consumeOtp(challenge.id),
    store.findOrCreateUserByEmail(
      normalized,
      fingerprint,
      getTrialPolicy(c.env),
      warmUser?.kind === 'missing' ? { knownNewUser: true } : undefined,
    ),
    getEffectiveRuntimeConfig(c.env, store, configCache),
  ]);
  if (!consumed) {
    authWarmCache.deleteOtp(normalized);
    return c.json({ error: 'OTP_NOT_FOUND', message: '验证码无效或已使用，请重新发送。' }, 400);
  }

  const { profile, entitlement, isNewUser } = userResult;
  if (profile.isDisabled) {
    disabledCache.set(profile.userId, true);
    return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
  }
  authWarmCache.markOtpConsumed(normalized, challenge.id);
  authWarmCache.setUserByEmail(normalized, { profile, entitlement });
  disabledCache.set(profile.userId, false);
  const tokens = await issueSessionTokens(profile.userId, profile.email, c.env.JWT_SECRET);
  warmCache.set(entitlement);

  c.header(
    'Server-Timing',
    `verify-otp;dur=${Date.now() - t0};desc="${warmHit ? 'warm-otp' : 'cold'}-${isNewUser ? 'new' : 'existing'}"`,
  );
  return c.json({
    ok: true,
    isNewUser,
    ...tokens,
    profile,
    entitlement: presentEntitlementForClient(entitlement, runtimeConfig),
    runtimeConfig,
  });
}

async function handleRefreshToken(
  c: RouteContext,
  resolveDeps: ResolveDepsFn,
  configCache: RuntimeConfigWarmCache,
  disabledCache: AccountDisabledCache,
) {
  const { store } = resolveDeps(c.env);
  const body = (await c.req.json().catch(() => ({}))) as { refreshToken?: string };
  const payload = await verifyJwt(body.refreshToken?.trim() || '', c.env.JWT_SECRET, 'refresh');
  if (!payload) {
    return c.json({ error: 'REFRESH_INVALID', message: '登录已过期，请重新登录。' }, 401);
  }
  const [found, runtimeConfig] = await Promise.all([
    store.getProfileAndEntitlement(payload.sub),
    getEffectiveRuntimeConfig(c.env, store, configCache),
  ]);
  if (!found) {
    return c.json({ error: 'USER_NOT_FOUND', message: '账号不存在。' }, 401);
  }
  if (found.profile.isDisabled) {
    disabledCache.set(found.profile.userId, true);
    return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
  }
  disabledCache.set(found.profile.userId, false);
  const tokens = await issueSessionTokens(found.profile.userId, found.profile.email, c.env.JWT_SECRET);
  return c.json({
    ok: true,
    ...tokens,
    profile: found.profile,
    entitlement: presentEntitlementForClient(found.entitlement, runtimeConfig),
    runtimeConfig,
  });
}

async function handleGetMe(
  c: RouteContext,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  configCache: RuntimeConfigWarmCache,
) {
  const { store } = resolveDeps(c.env);
  const session = c.get('session')!;
  const [found, runtimeConfig] = await Promise.all([
    store.getProfileAndEntitlement(session.sub),
    getEffectiveRuntimeConfig(c.env, store, configCache),
  ]);
  if (!found) return c.json({ error: 'USER_NOT_FOUND' }, 404);
  if (found.profile.isDisabled) {
    return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
  }
  warmCache.set(found.entitlement);
  return c.json({
    ok: true,
    profile: found.profile,
    entitlement: presentEntitlementForClient(found.entitlement, runtimeConfig),
    runtimeConfig,
  });
}

async function handlePatchMe(
  c: RouteContext,
  resolveDeps: ResolveDepsFn,
  authWarmCache: AuthWarmCache,
  configCache: RuntimeConfigWarmCache,
) {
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
  authWarmCache.invalidateUserById(session.sub);
  const [found, runtimeConfig] = await Promise.all([
    store.getProfileAndEntitlement(session.sub),
    getEffectiveRuntimeConfig(c.env, store, configCache),
  ]);
  return c.json({
    ok: true,
    profile: found?.profile,
    entitlement: found ? presentEntitlementForClient(found.entitlement, runtimeConfig) : undefined,
    runtimeConfig,
  });
}

export function registerAuthRoutes(
  app: BackendApp,
  requireAuth: RequireAuthMiddleware,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  authWarmCache: AuthWarmCache,
  configCache: RuntimeConfigWarmCache,
  disabledCache: AccountDisabledCache,
): void {
  app.get('/v1/config', async (c) => {
    const { store } = resolveDeps(c.env);
    const config = await getEffectiveRuntimeConfig(c.env, store, configCache);
    c.header('Cache-Control', 'public, max-age=30');
    return c.json({ ok: true, config });
  });

  app.post('/v1/auth/email/send-otp', (c) =>
    handleSendOtp(c, resolveDeps, warmCache, authWarmCache, configCache, disabledCache),
  );
  app.post('/v1/auth/email/verify-otp', (c) =>
    handleVerifyOtp(c, resolveDeps, warmCache, authWarmCache, configCache, disabledCache),
  );
  app.post('/v1/auth/refresh', (c) => handleRefreshToken(c, resolveDeps, configCache, disabledCache));
  app.get('/v1/me', requireAuth, (c) => handleGetMe(c, resolveDeps, warmCache, configCache));
  app.patch('/v1/me', requireAuth, (c) => handlePatchMe(c, resolveDeps, authWarmCache, configCache));
}

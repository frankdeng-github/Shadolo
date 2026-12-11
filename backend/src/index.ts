import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { generateSixDigitOtp, verifyJwt, type SessionJwtPayload } from './crypto';
import {
  createProductionSpeechProviders,
  createResendEmailSender,
  type EmailSender,
  type SpeechProviders,
} from './providers';
import { InMemoryDataStore, SupabaseDataStore } from './store';
import type { DataStore, TtsCacheStore, WorkerEnv } from './types';
import {
  AccountDisabledCache,
  AuthWarmCache,
  buildDefaultRuntimeConfig,
  EntitlementWarmCache,
  MemoryTtsCacheStore,
  R2TtsCacheStore,
  RuntimeConfigWarmCache,
  type RequireAuthMiddleware,
} from './cache';
import { registerAdminRoutes } from './routes/admin';
import { registerAuthRoutes, type ResolvedGatewayDeps } from './routes/auth';
import { registerRewardsRoutes } from './routes/rewards';
import { registerSpeechRoutes } from './routes/speech';
import { registerSyncAndBillingRoutes } from './routes/sync-billing';

export { MemoryTtsCacheStore };

export interface GatewayDeps {
  store?: DataStore;
  cache?: TtsCacheStore;
  speech?: SpeechProviders;
  email?: EmailSender;
  otpGenerator?: () => string;
}

function isOriginAllowed(origin: string, allowedPatterns: string[]): boolean {
  if (!origin) return true;
  for (const pattern of allowedPatterns) {
    const trimmed = pattern.trim();
    if (!trimmed) continue;
    if (trimmed === '*') return true;
    if (trimmed.endsWith('*') && origin.startsWith(trimmed.slice(0, -1))) return true;
    if (origin === trimmed) return true;
  }
  return false;
}

function resolveRuntimeDeps(env: WorkerEnv, overrides: GatewayDeps = {}): ResolvedGatewayDeps {
  const store: DataStore =
    overrides.store ??
    (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
      ? new SupabaseDataStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
      : new InMemoryDataStore());

  return {
    store,
    cache: overrides.cache ?? new R2TtsCacheStore(env.TTS_CACHE),
    speech: overrides.speech ?? createProductionSpeechProviders(env),
    email: overrides.email ?? createResendEmailSender(env),
    otpGenerator: overrides.otpGenerator ?? generateSixDigitOtp,
  };
}

export function createBackendApp(depsOverrides: GatewayDeps = {}) {
  const app = new Hono<{ Bindings: WorkerEnv; Variables: { session?: SessionJwtPayload } }>();
  const warmCache = new EntitlementWarmCache();
  const authWarmCache = new AuthWarmCache();
  const configCache = new RuntimeConfigWarmCache();
  const disabledCache = new AccountDisabledCache();
  const resolveDeps = (env: WorkerEnv) => resolveRuntimeDeps(env, depsOverrides);

  app.use(
    '*',
    cors({
      origin: (origin, c) => {
        const patterns = (
          c.env?.ALLOWED_ORIGINS || 'chrome-extension://*,http://localhost:3000,http://localhost:5173'
        ).split(',');
        return isOriginAllowed(origin, patterns) ? origin || '*' : '';
      },
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type', 'X-Admin-Key'],
      exposeHeaders: [
        'X-Shadolo-Cache',
        'X-Shadolo-Provider',
        'X-Shadolo-Voice',
        'X-Shadolo-Tts-Used',
        'X-Shadolo-Tts-Limit',
        'Server-Timing',
      ],
      maxAge: 86400,
    }),
  );

  const requireAuth: RequireAuthMiddleware = async (c, next) => {
    const authHeader = c.req.header('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return c.json({ error: 'AUTH_REQUIRED', message: 'Missing bearer token.' }, 401);
    }
    const payload = await verifyJwt(token, c.env.JWT_SECRET, 'access');
    if (!payload) {
      return c.json({ error: 'TOKEN_INVALID', message: 'Access token is invalid or expired.' }, 401);
    }

    let isDisabled = c.env?.APP_ENV !== 'test' ? disabledCache.get(payload.sub) : null;
    if (isDisabled === null) {
      const { store } = resolveDeps(c.env);
      const found = await store.getProfileAndEntitlement(payload.sub);
      isDisabled = Boolean(found?.profile.isDisabled);
      if (c.env?.APP_ENV !== 'test') {
        disabledCache.set(payload.sub, isDisabled);
      }
    }
    if (isDisabled) {
      return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用，请联系管理员。' }, 403);
    }

    c.set('session', payload);
    await next();
  };

  app.onError((err, c) => {
    const msg = err instanceof Error ? err.message : 'Unexpected gateway error';
    return c.json({ error: 'GATEWAY_ERROR', message: msg }, 500);
  });

  app.get('/health', (c) =>
    c.json({ ok: true, service: 'shadolo-api', env: c.env?.APP_ENV || 'dev' }),
  );

  registerAuthRoutes(app, requireAuth, resolveDeps, warmCache, authWarmCache, configCache, disabledCache);
  registerRewardsRoutes(app, requireAuth, resolveDeps, warmCache, authWarmCache);
  registerSpeechRoutes(app, requireAuth, resolveDeps, warmCache, configCache);
  registerSyncAndBillingRoutes(app, requireAuth, resolveDeps, warmCache, authWarmCache);
  registerAdminRoutes(app, resolveDeps, warmCache, authWarmCache, configCache, disabledCache);

  return app;
}

export async function runTrialReminderJob(env: WorkerEnv, depsOverrides: GatewayDeps = {}): Promise<number> {
  const { store, email } = resolveRuntimeDeps(env, depsOverrides);
  const { config } = await store.getRuntimeConfig(buildDefaultRuntimeConfig(env));
  if (!config.billingEnabled) {
    return 0;
  }
  const dueUsers = await store.listDueTrialReminders(48);
  let sent = 0;
  for (const user of dueUsers) {
    try {
      await email.sendTrialReminder(user.email, user.trialEndsAt);
      await store.markTrialReminderSent(user.userId);
      sent += 1;
    } catch (err) {
      console.warn(
        `[Shadolo:trial-reminder] Failed for user ${user.userId}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return sent;
}

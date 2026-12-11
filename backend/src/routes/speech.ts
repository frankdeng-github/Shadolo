import type { Context } from 'hono';
import { sha256Hex, type SessionJwtPayload } from '../crypto';
import type {
  AppRuntimeConfig,
  DataStore,
  EntitlementRecord,
  FreeModeQuotaPolicy,
  WorkerEnv,
} from '../types';
import {
  buildDefaultRuntimeConfig,
  FAST_PATH_ASR_BUFFER_SEC,
  FAST_PATH_TTS_BUFFER_CHARS,
  isEntitlementActiveNow,
  quotaErrorStatus,
  runInBackground,
  type BackendApp,
  type EntitlementWarmCache,
  type RequireAuthMiddleware,
  type RuntimeConfigWarmCache,
} from '../cache';
import type { ResolveDepsFn, ResolvedGatewayDeps } from './auth';

type RouteCtx = Context<{
  Bindings: WorkerEnv;
  Variables: { session?: SessionJwtPayload };
}>;

interface ParsedTtsInput {
  text: string;
  lang: string;
  accent: 'us' | 'uk' | 'zh';
  tier: 'standard' | 'hd';
}

interface ParsedAsrInput {
  audioBuf: ArrayBuffer;
  filename: string;
  mimeType: string;
  lang: string;
  billableSeconds: number;
}

async function parseTtsInput(c: RouteCtx): Promise<ParsedTtsInput | Response> {
  const body = (await c.req.json().catch(() => ({}))) as {
    text?: string;
    lang?: string;
    accent?: 'us' | 'uk' | 'zh';
    tier?: 'standard' | 'hd';
  };
  const text = (body.text || '').trim();
  if (!text) return c.json({ error: 'EMPTY_TEXT', message: 'Text is required.' }, 400);
  if (text.length > 1000) {
    return c.json({ error: 'TEXT_TOO_LONG', message: '单句长度不能超过 1000 字符。' }, 400);
  }
  const lang = (body.lang || 'en-US').trim();
  return {
    text,
    lang,
    accent: body.accent ?? (lang.toLowerCase().startsWith('zh') ? 'zh' : 'us'),
    tier: body.tier === 'hd' ? 'hd' : 'standard',
  };
}

async function resolveRuntimeConfig(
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

function resolveFreeModePolicy(config: AppRuntimeConfig): FreeModeQuotaPolicy | null {
  if (config.billingEnabled) return null;
  return {
    ttsCharsLimit: config.freeTtsCharsLimit,
    asrSecondsLimit: config.freeAsrSecondsLimit,
  };
}

async function serveCachedTts(
  c: RouteCtx,
  userId: string,
  cachedAudio: ArrayBuffer,
  warm: EntitlementRecord | null,
  freeModePolicy: FreeModeQuotaPolicy | null,
  store: DataStore,
  warmCache: EntitlementWarmCache,
): Promise<Response> {
  let activeEnt: EntitlementRecord;
  if (warm && (freeModePolicy !== null || isEntitlementActiveNow(warm))) {
    activeEnt = freeModePolicy
      ? {
          ...warm,
          ttsCharsLimit: Math.max(warm.ttsCharsLimit, freeModePolicy.ttsCharsLimit),
          asrSecondsLimit: Math.max(warm.asrSecondsLimit, freeModePolicy.asrSecondsLimit),
        }
      : warm;
  } else {
    const gate = await store.consumeQuotaAtomic(userId, 0, 0, freeModePolicy);
    warmCache.set(gate.entitlement);
    if (!gate.allowed) {
      return c.json({ error: gate.reason, entitlement: gate.entitlement }, quotaErrorStatus(gate.reason));
    }
    activeEnt = gate.entitlement;
  }
  runInBackground(
    c,
    store.recordDailyUsage({
      userId,
      ttsChars: 0,
      ttsCacheHit: true,
      asrSeconds: 0,
      providerTts: 'r2-cache',
      providerAsr: '',
    }),
  );
  return new Response(cachedAudio, {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'X-Shadolo-Cache': 'HIT',
      'X-Shadolo-Provider': 'r2-cache',
      'X-Shadolo-Tts-Used': String(activeEnt.ttsCharsUsed),
      'X-Shadolo-Tts-Limit': String(activeEnt.ttsCharsLimit),
    },
  });
}

function canUseFastPathTts(
  warm: EntitlementRecord | null,
  charCount: number,
  freeModePolicy: FreeModeQuotaPolicy | null,
): warm is EntitlementRecord {
  if (!warm) return false;
  if (freeModePolicy) {
    const limit = Math.max(warm.ttsCharsLimit, freeModePolicy.ttsCharsLimit);
    return limit - (warm.ttsCharsUsed + charCount) >= FAST_PATH_TTS_BUFFER_CHARS;
  }
  return (
    isEntitlementActiveNow(warm) &&
    warm.ttsCharsLimit - (warm.ttsCharsUsed + charCount) >= FAST_PATH_TTS_BUFFER_CHARS
  );
}

async function synthesizeUncachedTts(
  c: RouteCtx,
  userId: string,
  input: ParsedTtsInput,
  cacheKey: string,
  warm: EntitlementRecord | null,
  config: AppRuntimeConfig,
  freeModePolicy: FreeModeQuotaPolicy | null,
  deps: ResolvedGatewayDeps,
  warmCache: EntitlementWarmCache,
): Promise<Response> {
  const { store, cache, speech } = deps;
  let responseEnt: EntitlementRecord;
  let synth: Awaited<ReturnType<typeof speech.synthesizeTts>>;
  const bgTasks: Array<Promise<unknown>> = [];
  const synthInput = {
    ...input,
    tier: !config.billingEnabled && config.freeApiFirst ? ('standard' as const) : input.tier,
    freeApiFirst: config.freeApiFirst,
  };

  if (canUseFastPathTts(warm, input.text.length, freeModePolicy)) {
    synth = await speech.synthesizeTts(synthInput);
    const effectiveLimit = freeModePolicy
      ? Math.max(warm.ttsCharsLimit, freeModePolicy.ttsCharsLimit)
      : warm.ttsCharsLimit;
    responseEnt = {
      ...warm,
      ttsCharsUsed: warm.ttsCharsUsed + input.text.length,
      ttsCharsLimit: effectiveLimit,
    };
    warmCache.set(responseEnt);
    bgTasks.push(
      store.consumeQuotaAtomic(userId, input.text.length, 0, freeModePolicy).then((q) => warmCache.set(q.entitlement)),
    );
  } else {
    const quota = await store.consumeQuotaAtomic(userId, input.text.length, 0, freeModePolicy);
    warmCache.set(quota.entitlement);
    if (!quota.allowed) {
      return c.json({ error: quota.reason, entitlement: quota.entitlement }, quotaErrorStatus(quota.reason));
    }
    responseEnt = quota.entitlement;
    synth = await speech.synthesizeTts(synthInput);
  }

  bgTasks.push(
    cache.put(cacheKey, synth.audio, synth.contentType),
    store.recordDailyUsage({
      userId,
      ttsChars: input.text.length,
      ttsCacheHit: false,
      asrSeconds: 0,
      providerTts: synth.provider,
      providerAsr: '',
    }),
  );
  runInBackground(c, Promise.all(bgTasks));

  return new Response(synth.audio, {
    status: 200,
    headers: {
      'Content-Type': synth.contentType,
      'X-Shadolo-Cache': 'MISS',
      'X-Shadolo-Provider': synth.provider,
      'X-Shadolo-Voice': synth.voice,
      'X-Shadolo-Tts-Used': String(responseEnt.ttsCharsUsed),
      'X-Shadolo-Tts-Limit': String(responseEnt.ttsCharsLimit),
    },
  });
}

async function parseAsrInput(c: RouteCtx): Promise<ParsedAsrInput | Response> {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob)) {
    return c.json({ error: 'MISSING_AUDIO_FILE', message: 'Audio file is required.' }, 400);
  }
  if (file.size === 0 || file.size > 5 * 1024 * 1024) {
    return c.json({ error: 'AUDIO_SIZE_INVALID', message: '音频大小需在 1B – 5MB 之间。' }, 400);
  }
  const rawDurationSec = Number(form?.get('durationSec') || '6');
  if (Number.isFinite(rawDurationSec) && rawDurationSec > 45) {
    return c.json({ error: 'AUDIO_TOO_LONG', message: '单次跟读录音不能超过 45 秒。' }, 400);
  }
  const validSec = Number.isFinite(rawDurationSec) && rawDurationSec > 0 ? rawDurationSec : 6;
  const filename = 'name' in file && typeof file.name === 'string' ? file.name : 'clip.webm';
  return {
    audioBuf: await file.arrayBuffer(),
    filename,
    mimeType: file.type || 'audio/webm',
    lang: String(form?.get('lang') || 'en-US'),
    billableSeconds: Math.max(1, Math.min(45, Math.ceil(validSec))),
  };
}

function canUseFastPathAsr(
  warm: EntitlementRecord | null,
  seconds: number,
  freeModePolicy: FreeModeQuotaPolicy | null,
): warm is EntitlementRecord {
  if (!warm) return false;
  if (freeModePolicy) {
    const limit = Math.max(warm.asrSecondsLimit, freeModePolicy.asrSecondsLimit);
    return limit - (warm.asrSecondsUsed + seconds) >= FAST_PATH_ASR_BUFFER_SEC;
  }
  return (
    isEntitlementActiveNow(warm) &&
    warm.asrSecondsLimit - (warm.asrSecondsUsed + seconds) >= FAST_PATH_ASR_BUFFER_SEC
  );
}

export function registerSpeechRoutes(
  app: BackendApp,
  requireAuth: RequireAuthMiddleware,
  resolveDeps: ResolveDepsFn,
  warmCache: EntitlementWarmCache,
  configCache: RuntimeConfigWarmCache,
): void {
  app.post('/v1/tts/synthesize', requireAuth, async (c) => {
    const deps = resolveDeps(c.env);
    const session = c.get('session')!;
    const config = await resolveRuntimeConfig(c.env, deps.store, configCache);
    if (!config.cloudSpeechEnabled) {
      return c.json(
        {
          error: 'CLOUD_SPEECH_DISABLED',
          message: '云端语音服务维护中，已自动切换为浏览器本地语音。',
        },
        503,
      );
    }

    const parsed = await parseTtsInput(c);
    if (parsed instanceof Response) return parsed;

    const freeModePolicy = resolveFreeModePolicy(config);
    const cacheTier = !config.billingEnabled && config.freeApiFirst ? 'standard' : parsed.tier;
    const cacheHash = await sha256Hex(`${cacheTier}|${parsed.accent}|${parsed.lang.toLowerCase()}|${parsed.text}`);
    const cacheKey = `tts/v1/${cacheTier}/${parsed.accent}/${parsed.lang.toLowerCase()}/${cacheHash}.mp3`;
    const cachedAudio = await deps.cache.get(cacheKey);
    const warm = c.env?.APP_ENV !== 'test' ? warmCache.get(session.sub) : null;

    if (cachedAudio) {
      return serveCachedTts(c, session.sub, cachedAudio, warm, freeModePolicy, deps.store, warmCache);
    }
    return synthesizeUncachedTts(
      c,
      session.sub,
      parsed,
      cacheKey,
      warm,
      config,
      freeModePolicy,
      deps,
      warmCache,
    );
  });

  app.post('/v1/asr/transcribe', requireAuth, async (c) => {
    const { store, speech } = resolveDeps(c.env);
    const session = c.get('session')!;
    const config = await resolveRuntimeConfig(c.env, store, configCache);
    if (!config.cloudSpeechEnabled) {
      return c.json(
        {
          error: 'CLOUD_SPEECH_DISABLED',
          message: '云端语音识别维护中，已自动切换为设备端识别。',
        },
        503,
      );
    }

    const parsed = await parseAsrInput(c);
    if (parsed instanceof Response) return parsed;

    const freeModePolicy = resolveFreeModePolicy(config);
    const warm = c.env?.APP_ENV !== 'test' ? warmCache.get(session.sub) : null;
    const asrPayload = {
      audio: parsed.audioBuf,
      filename: parsed.filename,
      mimeType: parsed.mimeType,
      lang: parsed.lang,
    };

    let responseEnt: EntitlementRecord;
    let result: Awaited<ReturnType<typeof speech.transcribeAsr>>;
    const bgTasks: Array<Promise<unknown>> = [];

    if (canUseFastPathAsr(warm, parsed.billableSeconds, freeModePolicy)) {
      result = await speech.transcribeAsr(asrPayload);
      const effectiveLimit = freeModePolicy
        ? Math.max(warm.asrSecondsLimit, freeModePolicy.asrSecondsLimit)
        : warm.asrSecondsLimit;
      responseEnt = {
        ...warm,
        asrSecondsUsed: warm.asrSecondsUsed + parsed.billableSeconds,
        asrSecondsLimit: effectiveLimit,
      };
      warmCache.set(responseEnt);
      bgTasks.push(
        store
          .consumeQuotaAtomic(session.sub, 0, parsed.billableSeconds, freeModePolicy)
          .then((q) => warmCache.set(q.entitlement)),
      );
    } else {
      const quota = await store.consumeQuotaAtomic(session.sub, 0, parsed.billableSeconds, freeModePolicy);
      warmCache.set(quota.entitlement);
      if (!quota.allowed) {
        return c.json({ error: quota.reason, entitlement: quota.entitlement }, quotaErrorStatus(quota.reason));
      }
      responseEnt = quota.entitlement;
      result = await speech.transcribeAsr(asrPayload);
    }

    bgTasks.push(
      store.recordDailyUsage({
        userId: session.sub,
        ttsChars: 0,
        ttsCacheHit: false,
        asrSeconds: parsed.billableSeconds,
        providerTts: '',
        providerAsr: result.provider,
      }),
    );
    runInBackground(c, Promise.all(bgTasks));

    return c.json({ ok: true, text: result.text, provider: result.provider, entitlement: responseEnt });
  });
}

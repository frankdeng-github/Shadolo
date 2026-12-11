import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createBackendApp, MemoryTtsCacheStore } from './index';
import type { WorkerEnv } from './types';

function loadDevVars(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

const vars = loadDevVars(path.resolve(process.cwd(), '.dev.vars'));
const env: WorkerEnv = {
  APP_ENV: 'local-dev',
  JWT_SECRET: vars.JWT_SECRET || 'local-dev-fallback-secret-change-me-32bytes',
  ADMIN_API_KEY: vars.ADMIN_API_KEY || 'shadolo-local-admin',
  BILLING_ENABLED_DEFAULT: vars.BILLING_ENABLED_DEFAULT || 'false',
  FREE_TTS_CHARS_LIMIT: vars.FREE_TTS_CHARS_LIMIT || '50000',
  FREE_ASR_SECONDS_LIMIT: vars.FREE_ASR_SECONDS_LIMIT || '7200',
  SUPABASE_URL: vars.SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: vars.SUPABASE_SERVICE_ROLE_KEY,
  RESEND_API_KEY: vars.RESEND_API_KEY,
  EMAIL_FROM: vars.EMAIL_FROM || 'Shadolo <onboarding@resend.dev>',
  ALLOWED_ORIGINS: vars.ALLOWED_ORIGINS || 'chrome-extension://*,http://localhost:3000,http://localhost:5173',
  TRIAL_DAYS: vars.TRIAL_DAYS || '7',
  TRIAL_TTS_CHARS_LIMIT: vars.TRIAL_TTS_CHARS_LIMIT || '20000',
  TRIAL_ASR_SECONDS_LIMIT: vars.TRIAL_ASR_SECONDS_LIMIT || '3600',
  PRO_TTS_CHARS_LIMIT: vars.PRO_TTS_CHARS_LIMIT || '200000',
  PRO_ASR_SECONDS_LIMIT: vars.PRO_ASR_SECONDS_LIMIT || '36000',
  AZURE_SPEECH_KEY: vars.AZURE_SPEECH_KEY,
  AZURE_SPEECH_REGION: vars.AZURE_SPEECH_REGION || 'eastasia',
  GOOGLE_CLOUD_TTS_KEY: vars.GOOGLE_CLOUD_TTS_KEY,
  SILICONFLOW_API_KEY: vars.SILICONFLOW_API_KEY,
  GROQ_API_KEY: vars.GROQ_API_KEY,
};

const app = createBackendApp({ cache: new MemoryTtsCacheStore() });
const port = Number(process.env.PORT || '8787');

const server = http.createServer(async (req, res) => {
  try {
    const url = `http://127.0.0.1:${port}${req.url || '/'}`;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const bodyBuf = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (v !== undefined) {
        headers.set(k, v);
      }
    }

    const request = new Request(url, {
      method: req.method || 'GET',
      headers,
      body: req.method && !['GET', 'HEAD'].includes(req.method) ? bodyBuf : undefined,
    });

    const t0 = Date.now();
    const response = await app.fetch(request, env);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const outBuf = Buffer.from(await response.arrayBuffer());
    console.log(`[shadolo-dev] ${req.method} ${req.url} -> ${response.status} (${outBuf.length}B, ${Date.now() - t0}ms)`);
    res.end(outBuf);
  } catch (err) {
    console.error('[shadolo-dev] unhandled error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'DEV_SERVER_ERROR', message: err instanceof Error ? err.message : String(err) }));
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[shadolo-dev] Ready on http://127.0.0.1:${port}`);
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const base = env.SUPABASE_URL.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
    const headers: Record<string, string> = { apikey: env.SUPABASE_SERVICE_ROLE_KEY.trim() };
    if (!env.SUPABASE_SERVICE_ROLE_KEY.trim().startsWith('sb_secret_')) {
      headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY.trim()}`;
    }
    void fetch(`${base}/rest/v1/email_otp_codes?select=id&limit=1`, { headers }).catch(() => {});
  }
});

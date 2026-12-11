# Shadolo Cloud Gateway (`backend/`)

Cloudflare Workers + R2 + Supabase + Resend backend gateway for Shadolo Chrome Extension.

## Deployed Endpoints (Production)

- **Worker Base URL**: `https://shadolo-api.shadolo-studio.workers.dev`
- **Health Check**: `GET /health`
- **Public Runtime Config**: `GET /v1/config`
- **Admin Control Panel**: `GET /admin` (authenticates via `X-Admin-Key` header matching Worker secret `ADMIN_API_KEY`)
- **R2 Bucket**: `shadolo-tts-cache` (location hint: `apac`, Standard class)
- **Scheduled Cron**: `0 1 * * *` (01:00 UTC / 09:00 Beijing Time — Day-5 trial reminder)

> Note: Never commit real secrets, tokens, or `backend/.dev.vars` to git. Keep local secrets only in gitignored `backend/.dev.vars` and `.env.local`.

## Quick Setup (Fresh Environment)

1. **Create Supabase Project (`ap-southeast-1` Singapore)** and run [`supabase/schema.sql`](./supabase/schema.sql) in the SQL Editor.
   - For existing databases upgrading to remote billing/runtime config & account control, run [`supabase/migration_20261211_admin_control.sql`](./supabase/migration_20261211_admin_control.sql) (idempotent).
2. **Create Cloudflare R2 bucket** (after enabling R2 in Cloudflare Dashboard):
   ```bash
   npx wrangler r2 bucket create shadolo-tts-cache --location apac
   ```
3. **Configure Secrets**:
   - Local dev: keep secrets in gitignored `backend/.dev.vars`.
   - Production Cloudflare Worker secrets (`npx wrangler secret put <KEY>` or `npx wrangler secret bulk`):
     - `JWT_SECRET`
     - `ADMIN_API_KEY` (required for `/admin` & `/admin/api/*`)
     - `SUPABASE_URL`
     - `SUPABASE_SERVICE_ROLE_KEY`
     - `RESEND_API_KEY`
     - `GOOGLE_CLOUD_TTS_KEY`
     - `SILICONFLOW_API_KEY`
     - `AZURE_SPEECH_KEY`
     - `AZURE_SPEECH_REGION`
     - `GROQ_API_KEY`
4. **Verify & Deploy**:
   ```bash
   pnpm install
   pnpm test
   pnpm typecheck
   # Interactive OAuth or non-interactive API Token (recommended for SSH/headless):
   CLOUDFLARE_API_TOKEN="<your-token>" pnpm deploy
   ```
5. **Post-Deploy Verification**:
   ```bash
   curl -sS https://shadolo-api.shadolo-studio.workers.dev/health
   curl -sS https://shadolo-api.shadolo-studio.workers.dev/v1/config
   # Verify admin auth + DB persistence (`persistedInDb: true`):
   curl -sS -H "X-Admin-Key: <ADMIN_API_KEY>" https://shadolo-api.shadolo-studio.workers.dev/admin/api/overview
   ```
6. **Seed a Redeem Code (Supabase SQL Editor or `/admin` UI)**:
   ```sql
   insert into public.redeem_codes (code, plan, duration_days, max_uses, note)
   values ('SHADOLO-PRO-30D', 'pro_monthly', 30, 10, 'Early-bird launch code');
   ```

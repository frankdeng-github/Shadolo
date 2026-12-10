# Shadolo Cloud Gateway (`backend/`)

Cloudflare Workers + R2 + Supabase + Resend backend gateway for Shadolo Chrome Extension.

## Quick Setup (Stage 1)

1. **Create Supabase Project (`ap-southeast-1` Singapore)** and run [`supabase/schema.sql`](./supabase/schema.sql) in the SQL Editor.
2. **Create Cloudflare R2 bucket**:
   ```bash
   npx wrangler r2 bucket create shadolo-tts-cache
   ```
3. **Configure Secrets**:
   ```bash
   cp .dev.vars.example .dev.vars
   # Fill in local secrets for `pnpm dev`, and for production run:
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put AZURE_SPEECH_KEY
   npx wrangler secret put AZURE_SPEECH_REGION
   npx wrangler secret put GROQ_API_KEY
   ```
4. **Verify & Deploy**:
   ```bash
   pnpm install
   pnpm test
   pnpm typecheck
   pnpm deploy
   ```
5. **Seed a Redeem Code (SQL Editor)**:
   ```sql
   insert into public.redeem_codes (code, plan, duration_days, max_uses, note)
   values ('SHADOLO-PRO-30D', 'pro_monthly', 30, 10, 'Early-bird launch code');
   ```

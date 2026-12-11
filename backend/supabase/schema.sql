-- Shadolo Commercial Backend Schema (Supabase PostgreSQL, Singapore ap-southeast-1)
-- Run inside Supabase SQL Editor or via `supabase db push`.

create extension if not exists pgcrypto;

-- 1. User profiles & onboarding / anti-abuse install fingerprint
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  install_fingerprint text,
  onboarding_completed boolean not null default false,
  preferred_source text not null default 'youtube',
  is_disabled boolean not null default false,
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_install_fp
  on public.user_profiles (install_fingerprint)
  where install_fingerprint is not null;

-- 2. Authoritative plan & quota entitlements (Service Role write-only)
create table if not exists public.user_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('free', 'trial', 'pro_monthly', 'pro_annual')) default 'trial',
  trial_eligible boolean not null default false,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  pro_expires_at timestamptz,
  tts_chars_used integer not null default 0 check (tts_chars_used >= 0),
  tts_chars_limit integer not null default 20000 check (tts_chars_limit >= 0),
  asr_seconds_used integer not null default 0 check (asr_seconds_used >= 0),
  asr_seconds_limit integer not null default 3600 check (asr_seconds_limit >= 0),
  quota_period_start timestamptz not null default now(),
  trial_reminder_sent boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 3. Redeem codes (Redeem cards for Xiaohongshu / Afdian / KOL promos)
create table if not exists public.redeem_codes (
  code text primary key,
  plan text not null check (plan in ('pro_monthly', 'pro_annual')),
  duration_days integer not null check (duration_days > 0),
  max_uses integer not null default 1 check (max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  expires_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.redeem_redemptions (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.redeem_codes(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (code, user_id)
);

-- 4. Lightweight cross-device sync (saved cards, mistake words, session progress, non-sensitive prefs)
create table if not exists public.user_sync_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null check (entity_type in ('saved_card', 'mistake_word', 'session', 'settings_pref')),
  entity_id text not null,
  payload jsonb not null,
  updated_at_ms bigint not null,
  deleted_at_ms bigint,
  primary key (user_id, entity_type, entity_id)
);

create index if not exists idx_user_sync_updated
  on public.user_sync_records (user_id, updated_at_ms);

-- 5. Daily usage ledger for cost & abuse monitoring
create table if not exists public.usage_daily (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  tts_chars integer not null default 0,
  tts_cache_hits integer not null default 0,
  asr_seconds integer not null default 0,
  provider_tts text not null default '',
  provider_asr text not null default '',
  primary key (day, user_id)
);

-- 6. Email OTP challenges (supports custom Resend delivery without Magic Link friction)
create table if not exists public.email_otp_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_otp_lookup
  on public.email_otp_codes (email, created_at desc);

-- 7. Global runtime control flags (remote billing toggle, cloud circuit breaker, free-mode limits)
create table if not exists public.app_runtime_config (
  id text primary key default 'global',
  billing_enabled boolean not null default false,
  cloud_speech_enabled boolean not null default true,
  free_api_first boolean not null default true,
  free_tts_chars_limit integer not null default 50000 check (free_tts_chars_limit >= 0),
  free_asr_seconds_limit integer not null default 7200 check (free_asr_seconds_limit >= 0),
  notice_banner text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.app_runtime_config (
  id,
  billing_enabled,
  cloud_speech_enabled,
  free_api_first,
  free_tts_chars_limit,
  free_asr_seconds_limit,
  notice_banner
)
values ('global', false, true, true, 50000, 7200, '')
on conflict (id) do nothing;

-- ============================================================================
-- Row Level Security (RLS)
-- Users can read their own profile/entitlements/sync records,
-- but CANNOT mutate entitlements, redeem codes, or usage ledgers directly.
-- All writes go through Cloudflare Worker using SUPABASE_SERVICE_ROLE_KEY.
-- ============================================================================

alter table public.user_profiles enable row level security;
alter table public.user_entitlements enable row level security;
alter table public.redeem_codes enable row level security;
alter table public.redeem_redemptions enable row level security;
alter table public.user_sync_records enable row level security;
alter table public.usage_daily enable row level security;
alter table public.email_otp_codes enable row level security;
alter table public.app_runtime_config enable row level security;

drop policy if exists "Users can read own profile" on public.user_profiles;
create policy "Users can read own profile"
  on public.user_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "Users can read own entitlements" on public.user_entitlements;
create policy "Users can read own entitlements"
  on public.user_entitlements for select
  using (auth.uid() = user_id);

drop policy if exists "Users can read own sync records" on public.user_sync_records;
create policy "Users can read own sync records"
  on public.user_sync_records for select
  using (auth.uid() = user_id);

-- ============================================================================
-- Atomic RPC: Consume TTS or ASR quota with expiration + monthly reset check
-- ============================================================================
create or replace function public.consume_quota_atomic(
  p_user_id uuid,
  p_tts_chars integer default 0,
  p_asr_seconds integer default 0
)
returns table (
  allowed boolean,
  reason text,
  plan text,
  tts_chars_used integer,
  tts_chars_limit integer,
  asr_seconds_used integer,
  asr_seconds_limit integer,
  trial_ends_at timestamptz,
  pro_expires_at timestamptz
)
language plpgsql
security definer
as $$
declare
  v_row public.user_entitlements%rowtype;
  v_now timestamptz := now();
begin
  select * into v_row
  from public.user_entitlements
  where user_id = p_user_id
  for update;

  if not found then
    return query select false, 'NOT_FOUND', 'free', 0, 0, 0, 0, null::timestamptz, null::timestamptz;
    return;
  end if;

  -- Check trial expiration
  if v_row.plan = 'trial' and v_row.trial_ends_at is not null and v_row.trial_ends_at <= v_now then
    update public.user_entitlements
      set plan = 'free', tts_chars_limit = 0, asr_seconds_limit = 0, updated_at = v_now
      where user_id = p_user_id;
    return query select false, 'TRIAL_EXPIRED', 'free', v_row.tts_chars_used, 0, v_row.asr_seconds_used, 0, v_row.trial_ends_at, v_row.pro_expires_at;
    return;
  end if;

  -- Check Pro expiration
  if v_row.plan in ('pro_monthly', 'pro_annual') and v_row.pro_expires_at is not null and v_row.pro_expires_at <= v_now then
    update public.user_entitlements
      set plan = 'free', tts_chars_limit = 0, asr_seconds_limit = 0, updated_at = v_now
      where user_id = p_user_id;
    return query select false, 'PRO_EXPIRED', 'free', v_row.tts_chars_used, 0, v_row.asr_seconds_used, 0, v_row.trial_ends_at, v_row.pro_expires_at;
    return;
  end if;

  -- Monthly quota rollover for active Pro subscriptions
  if v_row.plan in ('pro_monthly', 'pro_annual') and v_row.quota_period_start + interval '30 days' <= v_now then
    v_row.tts_chars_used := 0;
    v_row.asr_seconds_used := 0;
    v_row.quota_period_start := v_now;
    update public.user_entitlements
      set tts_chars_used = 0, asr_seconds_used = 0, quota_period_start = v_now, updated_at = v_now
      where user_id = p_user_id;
  end if;

  if v_row.plan = 'free' then
    return query select false, 'FREE_PLAN', v_row.plan, v_row.tts_chars_used, v_row.tts_chars_limit, v_row.asr_seconds_used, v_row.asr_seconds_limit, v_row.trial_ends_at, v_row.pro_expires_at;
    return;
  end if;

  if p_tts_chars > 0 and (v_row.tts_chars_used + p_tts_chars) > v_row.tts_chars_limit then
    return query select false, 'QUOTA_EXCEEDED_TTS', v_row.plan, v_row.tts_chars_used, v_row.tts_chars_limit, v_row.asr_seconds_used, v_row.asr_seconds_limit, v_row.trial_ends_at, v_row.pro_expires_at;
    return;
  end if;

  if p_asr_seconds > 0 and (v_row.asr_seconds_used + p_asr_seconds) > v_row.asr_seconds_limit then
    return query select false, 'QUOTA_EXCEEDED_ASR', v_row.plan, v_row.tts_chars_used, v_row.tts_chars_limit, v_row.asr_seconds_used, v_row.asr_seconds_limit, v_row.trial_ends_at, v_row.pro_expires_at;
    return;
  end if;

  update public.user_entitlements
    set tts_chars_used = v_row.tts_chars_used + greatest(0, p_tts_chars),
        asr_seconds_used = v_row.asr_seconds_used + greatest(0, p_asr_seconds),
        updated_at = v_now
    where user_id = p_user_id
    returning * into v_row;

  return query select true, 'OK', v_row.plan, v_row.tts_chars_used, v_row.tts_chars_limit, v_row.asr_seconds_used, v_row.asr_seconds_limit, v_row.trial_ends_at, v_row.pro_expires_at;
end;
$$;

-- ============================================================================
-- Atomic RPC: Redeem activation code (idempotent & concurrency-safe)
-- ============================================================================
create or replace function public.redeem_code_atomic(
  p_user_id uuid,
  p_code text
)
returns table (
  ok boolean,
  reason text,
  plan text,
  pro_expires_at timestamptz,
  tts_chars_limit integer,
  asr_seconds_limit integer
)
language plpgsql
security definer
as $$
declare
  v_code public.redeem_codes%rowtype;
  v_ent public.user_entitlements%rowtype;
  v_now timestamptz := now();
  v_base_expiry timestamptz;
  v_new_expiry timestamptz;
begin
  select * into v_code
  from public.redeem_codes
  where code = upper(trim(p_code))
  for update;

  if not found then
    return query select false, 'INVALID_CODE', 'free', null::timestamptz, 0, 0;
    return;
  end if;

  if v_code.expires_at is not null and v_code.expires_at <= v_now then
    return query select false, 'CODE_EXPIRED', 'free', null::timestamptz, 0, 0;
    return;
  end if;

  if exists (
    select 1 from public.redeem_redemptions
    where code = v_code.code and user_id = p_user_id
  ) then
    return query select false, 'ALREADY_REDEEMED', v_code.plan, null::timestamptz, 0, 0;
    return;
  end if;

  if v_code.used_count >= v_code.max_uses then
    return query select false, 'CODE_DEPLETED', 'free', null::timestamptz, 0, 0;
    return;
  end if;

  select * into v_ent
  from public.user_entitlements
  where user_id = p_user_id
  for update;

  v_base_expiry := greatest(coalesce(v_ent.pro_expires_at, v_now), v_now);
  v_new_expiry := v_base_expiry + make_interval(days => v_code.duration_days);

  update public.redeem_codes
    set used_count = used_count + 1
    where code = v_code.code;

  insert into public.redeem_redemptions (code, user_id, redeemed_at)
    values (v_code.code, p_user_id, v_now);

  update public.user_entitlements
    set plan = v_code.plan,
        pro_expires_at = v_new_expiry,
        tts_chars_used = 0,
        tts_chars_limit = 200000,
        asr_seconds_used = 0,
        asr_seconds_limit = 36000,
        quota_period_start = v_now,
        updated_at = v_now
    where user_id = p_user_id
    returning * into v_ent;

  return query select true, 'OK', v_ent.plan, v_ent.pro_expires_at, v_ent.tts_chars_limit, v_ent.asr_seconds_limit;
end;
$$;

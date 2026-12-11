-- Shadolo Incremental Migration (2026-12-11): Remote Billing Switch & Account Control
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.

alter table public.user_profiles
  add column if not exists is_disabled boolean not null default false;

alter table public.user_profiles
  add column if not exists admin_note text not null default '';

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

alter table public.app_runtime_config enable row level security;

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

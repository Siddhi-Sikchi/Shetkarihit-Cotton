-- Run after 001. These tables are server only. Never grant access to anon or authenticated.
create extension if not exists pgcrypto;
create table if not exists public.app_accounts (
  id uuid primary key default gen_random_uuid(),
  mobile text not null unique check (mobile ~ '^\+91[6-9][0-9]{9}$'),
  email text unique,
  password_hash text,
  created_at timestamptz not null default now()
);
create table if not exists public.app_otp_challenges (
  mobile text primary key,
  code_hash text not null,
  purpose text not null default 'register' check (purpose in ('register', 'signin')),
  expires_at timestamptz not null,
  next_send_at timestamptz not null,
  attempts integer not null default 0
);
alter table public.app_otp_challenges add column if not exists purpose text not null default 'register';
create table if not exists public.app_sessions (
  token_hash text primary key,
  account_id uuid not null references public.app_accounts(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.app_accounts enable row level security;
alter table public.app_otp_challenges enable row level security;
alter table public.app_sessions enable row level security;
revoke all on public.app_accounts, public.app_otp_challenges, public.app_sessions from anon, authenticated;

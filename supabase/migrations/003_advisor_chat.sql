-- Server-owned advisor history and rolling hourly quota. Apply after 002.
create table if not exists public.advisor_prompts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.app_accounts(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists advisor_prompts_account_time on public.advisor_prompts(account_id, created_at desc);
create table if not exists public.advisor_messages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.app_accounts(id) on delete cascade,
  role text not null check (role in ('user', 'model')),
  text text not null,
  source text,
  created_at timestamptz not null default now()
);
create index if not exists advisor_messages_account_time on public.advisor_messages(account_id, created_at desc);
alter table public.advisor_prompts enable row level security;
alter table public.advisor_messages enable row level security;
revoke all on public.advisor_prompts, public.advisor_messages from anon, authenticated;

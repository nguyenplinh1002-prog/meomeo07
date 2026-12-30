-- 0001_initial_schema.sql
-- SPOTLIGHT initial Postgres schema for Supabase (Transaction Pooler port 6543).
-- Security: Row Level Security (RLS) is ENABLED on EVERY table with ZERO policies,
-- so browser clients using SUPABASE_PUBLISHABLE_KEY cannot read or write any table directly.
-- All reads and writes must go through the authenticated Node.js server using DATABASE_URL.

create table if not exists public.players (
  id uuid primary key,
  branch text null check (branch is null or branch in ('solo', 'actor')),
  ap integer not null default 60 check (ap >= 0),
  ap_updated_at timestamptz not null default now(),
  cash integer not null default 500 check (cash >= 0),
  stress integer not null default 0 check (stress >= 0 and stress <= 100),
  career_rank integer not null default 1 check (career_rank >= 1),
  prologue_done boolean not null default false,
  chapter_done integer not null default 0 check (chapter_done >= 0),
  skills jsonb not null default '{
    "skill_prof": 5,
    "skill_charisma": 5,
    "skill_vocal": 5,
    "skill_dance": 5,
    "skill_stage": 5,
    "skill_artistry": 5,
    "skill_acting": 5,
    "skill_expr": 5,
    "skill_diction": 5,
    "skill_improv": 5
  }'::jsonb,
  adr numeric(6, 1) not null default 179.2,
  daily_date text not null,
  daily_counts jsonb not null default '{"activities":{},"skills":{}}'::jsonb,
  personalities jsonb not null default '{
    "disciplined": 20,
    "introverted": 20,
    "ambitious": 20,
    "warm": 20,
    "perfectionist": 20,
    "bold": 20,
    "pragmatic": 20
  }'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id bigserial primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  idempotency_key text not null,
  activity_id text not null,
  skill_id text null,
  choice_id text null,
  score_percent double precision null,
  ap_delta integer not null default 0,
  cash_delta integer not null default 0,
  stress_delta integer not null default 0,
  result_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  constraint activity_logs_player_idempotency_unique unique (player_id, idempotency_key)
);

create index if not exists idx_activity_logs_player_created
  on public.activity_logs (player_id, created_at desc);

create table if not exists public.finance_ledger (
  id bigserial primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  activity_log_id bigint not null references public.activity_logs(id) on delete cascade,
  activity_id text not null,
  cash_delta integer not null check (cash_delta <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_finance_ledger_player_created
  on public.finance_ledger (player_id, created_at desc);

-- Enable Row Level Security on EVERY table and intentionally create NO policies.
-- This blocks all direct browser access via Supabase REST/PostgREST using SUPABASE_PUBLISHABLE_KEY.
alter table public.players enable row level security;
alter table public.activity_logs enable row level security;
alter table public.finance_ledger enable row level security;

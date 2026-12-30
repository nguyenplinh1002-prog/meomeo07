-- 0003_daily_loop_progress.sql
-- Adds persistent daily-loop & career progression columns to public.players.
-- All new columns have safe DEFAULT values so previously created player rows continue working seamlessly.
-- `popularity` uses numeric(8, 1) to store exact decimal increments (e.g. +0.2 to +0.8 from status posts).
-- RLS remains ENABLED with ZERO policies (server-only access via DATABASE_URL).

alter table public.players
  add column if not exists pnp integer not null default 0 check (pnp >= 0),
  add column if not exists followers integer not null default 0 check (followers >= 0),
  add column if not exists popularity numeric(8, 1) not null default 0.0 check (popularity >= 0),
  add column if not exists portfolio_done boolean not null default false,
  add column if not exists career_progress jsonb not null default '{
    "rqTrainCount": 0,
    "rqJobCount": 0,
    "rqPostPracticeCount": 0,
    "gigsDone": 0
  }'::jsonb;

alter table public.players enable row level security;

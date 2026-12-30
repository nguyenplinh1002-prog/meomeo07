-- 0002_profiles.sql
-- SPOTLIGHT user profiles table mapping auth.users(id) to unique case-insensitive username.
-- Security: Row Level Security (RLS) is ENABLED with ZERO policies so browser clients
-- using SUPABASE_PUBLISHABLE_KEY cannot read or write public.profiles directly.
-- Do NOT modify 0001_initial_schema.sql.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (
    username = lower(username)
    and username ~ '^[a-z0-9_]{3,20}$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security and intentionally create NO policies.
alter table public.profiles enable row level security;

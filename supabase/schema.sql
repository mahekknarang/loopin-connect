-- Run this in the Supabase SQL Editor before starting LoopIn.
-- The application uses a server-side secret key, so it remains the only client
-- with direct table access. Never put that key in browser code.

create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  email text not null unique,
  password_hash text not null,
  community text not null check (char_length(trim(community)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.connection_requests (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references public.users(id) on delete cascade,
  to_user_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (from_user_id <> to_user_id),
  unique (from_user_id, to_user_id)
);

create table if not exists public.connections (
  user_a_id uuid not null references public.users(id) on delete cascade,
  user_b_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a_id, user_b_id),
  check (user_a_id < user_b_id)
);

create index if not exists connection_requests_recipient_pending_idx
  on public.connection_requests (to_user_id, status, created_at desc);
create index if not exists connections_user_a_idx on public.connections (user_a_id);
create index if not exists connections_user_b_idx on public.connections (user_b_id);

-- Keep table access private to server calls authenticated with the secret key.
alter table public.users enable row level security;
alter table public.connection_requests enable row level security;
alter table public.connections enable row level security;

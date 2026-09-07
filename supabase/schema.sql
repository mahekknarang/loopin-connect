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

-- Safe to run for projects that already have the original LoopIn tables.
alter table public.users add column if not exists avatar_url text;
alter table public.users add column if not exists bio text not null default '' check (char_length(bio) <= 280);
alter table public.users add column if not exists club text not null default '';
alter table public.users add column if not exists help_with text not null default '';
alter table public.users add column if not exists email_visible boolean not null default false;
alter table public.users add column if not exists discoverable boolean not null default true;
alter table public.users add column if not exists request_scope text not null default 'everyone' check (request_scope in ('everyone', 'shared_community'));
alter table public.users add column if not exists notifications_read_at timestamptz;
alter table public.users add column if not exists role text not null default 'Student' check (role in ('Student', 'Faculty', 'Admin Staff', 'Higher Official'));

-- Persistent, server-only login sessions. Tokens are stored hashed so a
-- Render restart or a closed browser tab does not sign a member out.
create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists user_sessions_user_idx on public.user_sessions(user_id);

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
alter table public.user_sessions enable row level security;

-- Profile pictures are stored as files, never as raw data in Postgres. The app
-- uploads using its server-only Supabase secret; public read makes avatar URLs
-- usable anywhere a person is shown.
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

-- Enable the database-change feed used by the open-browser notification bell.
do $$ begin
  if not exists (
    select 1 from pg_publication_rel pr
    join pg_publication p on p.oid = pr.prpubid
    join pg_class c on c.oid = pr.prrelid
    where p.pubname = 'supabase_realtime' and c.relname = 'connection_requests'
  ) then
    alter publication supabase_realtime add table public.connection_requests;
  end if;
end $$;

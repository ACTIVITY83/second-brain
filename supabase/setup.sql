-- =====================================================================
-- SECOND BRAIN v4 (Pure Web App) — Supabase PostgreSQL Setup
-- I-paste ang BUONG file na ito sa Supabase -> SQL Editor -> Run
-- =====================================================================

create table if not exists public.sb_settings (
  key text primary key,
  value text not null
);

insert into public.sb_settings (key, value)
values ('app_pin', '1234')
on conflict (key) do nothing;

create table if not exists public.captures (
  id text primary key,
  created_at timestamptz not null default now(),
  source text not null default 'text',
  original text not null default '',
  summary text not null default '',
  ai_json jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  file_url text not null default '',
  by_user text not null default 'Me'
);

create table if not exists public.tasks (
  id text primary key,
  capture_id text not null default '',
  kind text not null default 'task',
  title text not null,
  owner text not null default '',
  due_date text not null default '',
  priority text not null default '',
  area text not null default 'Inbox',
  status text not null default 'open',
  verify text not null default 'no',
  verified text not null default '',
  created_at timestamptz not null default now(),
  done_at timestamptz,
  flags text not null default '',
  by_user text not null default 'Me'
);

create table if not exists public.people (
  name text primary key,
  role text not null default '',
  organization text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_captures_status on public.captures (status, created_at desc);
create index if not exists idx_tasks_status on public.tasks (status, due_date);

-- Row Level Security: NAKA-LOCK ang lahat ng tables sa public anon key.
-- Tanging ang Edge Function (na may PIN check + Service Role) lang ang makakabasa at makakasulat!
alter table public.sb_settings enable row level security;
alter table public.captures enable row level security;
alter table public.tasks enable row level security;
alter table public.people enable row level security;

-- Storage bucket para sa voice recordings (private / signed or public playback url)
insert into storage.buckets (id, name, public)
values ('voice-notes', 'voice-notes', true)
on conflict (id) do nothing;

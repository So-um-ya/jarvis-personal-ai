-- =============================================================================
-- Jarvis AI — complete database schema
--
-- Run this whole file in the Supabase SQL Editor (Database → SQL Editor → New
-- query → paste → Run). It is safe to run on a new project and to run again
-- on an existing one: every statement checks what already exists, so it only
-- adds what is missing and refreshes functions, triggers and policies.
--
-- Contents
--   1. Helpers
--   2. Profiles
--   3. Conversations and messages
--   4. Assistant settings
--   5. Files (table, search, private Storage bucket)
--   6. Live activity (tool_events)
--   7. Workflows (workflows, workflow_steps, workflow_templates, workflow_schedules, worker lease)
--   8. Realtime
--
-- Every table uses Row Level Security: users can only reach their own rows.
-- =============================================================================

-- gen_random_uuid() is built into Postgres 13+, so no extension is needed.

-- -----------------------------------------------------------------------------
-- 1. Helpers
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Profiles
-- -----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url text check (char_length(avatar_url) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically for every new auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

grant select, update on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Conversations and messages
-- -----------------------------------------------------------------------------

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text check (char_length(title) <= 200),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null check (char_length(content) <= 32000),
  source text not null default 'text' check (source in ('text', 'voice')),
  -- Free-form metadata: tool activity behind a reply, interrupted replies.
  -- A pgvector `embedding` column can be added later without changing the API.
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at);
create index if not exists messages_user_created_idx
  on public.messages (user_id, created_at desc);

-- Keep conversations sorted by latest activity.
create or replace function public.touch_conversation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.conversations
     set updated_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

drop policy if exists "conversations_select_own" on public.conversations;
create policy "conversations_select_own" on public.conversations
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "conversations_insert_own" on public.conversations;
create policy "conversations_insert_own" on public.conversations
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "conversations_update_own" on public.conversations;
create policy "conversations_update_own" on public.conversations
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_delete_own" on public.conversations
  for delete to authenticated using ((select auth.uid()) = user_id);

-- A message must belong to the caller and to one of the caller's conversations.
drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own" on public.messages
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
       where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own" on public.messages
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Assistant settings
-- -----------------------------------------------------------------------------

create table if not exists public.assistant_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  assistant_name text check (char_length(assistant_name) between 1 and 40),
  assistant_instructions text check (char_length(assistant_instructions) <= 4000),
  voice text check (char_length(voice) <= 40),
  realtime_model text check (char_length(realtime_model) <= 80),
  preferred_mode text not null default 'voice' check (preferred_mode in ('voice', 'text')),
  auto_greet boolean not null default true,
  turn_eagerness text not null default 'auto' check (turn_eagerness in ('auto', 'low', 'medium', 'high')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Capability switches (web browsing, connected apps) and whether Jarvis asks
-- before changing data in connected apps. Added separately so existing
-- projects gain them too.
alter table public.assistant_settings add column if not exists browser_enabled boolean not null default true;
alter table public.assistant_settings add column if not exists apps_enabled boolean not null default true;
alter table public.assistant_settings add column if not exists confirm_actions boolean not null default true;

drop trigger if exists assistant_settings_set_updated_at on public.assistant_settings;
create trigger assistant_settings_set_updated_at
  before update on public.assistant_settings
  for each row execute function public.set_updated_at();

alter table public.assistant_settings enable row level security;

drop policy if exists "assistant_settings_select_own" on public.assistant_settings;
create policy "assistant_settings_select_own" on public.assistant_settings
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "assistant_settings_insert_own" on public.assistant_settings;
create policy "assistant_settings_insert_own" on public.assistant_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "assistant_settings_update_own" on public.assistant_settings;
create policy "assistant_settings_update_own" on public.assistant_settings
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update on public.assistant_settings to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Files
-- Bytes live in a private Storage bucket under <user_id>/<file_id>/<name>;
-- extracted text lives in the table so reading and searching never re-parse.
-- -----------------------------------------------------------------------------

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 255),
  mime_type text not null default 'application/octet-stream' check (char_length(mime_type) <= 255),
  size_bytes bigint not null check (size_bytes >= 0),
  storage_path text not null unique,
  kind text not null default 'other'
    check (kind in ('pdf', 'document', 'spreadsheet', 'presentation', 'text', 'code', 'image', 'audio', 'video', 'archive', 'other')),
  status text not null default 'uploading' check (status in ('uploading', 'processing', 'ready', 'failed')),
  source text not null default 'upload' check (source in ('upload', 'assistant')),
  content text,
  content_chars integer not null default 0,
  -- Why content is missing or partial (e.g. "Scanned PDF, read with OCR").
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('simple', left(coalesce(content, ''), 400000)), 'B')
  ) stored
);

create index if not exists files_user_created_idx on public.files (user_id, created_at desc);
create index if not exists files_search_idx on public.files using gin (search);

drop trigger if exists files_set_updated_at on public.files;
create trigger files_set_updated_at
  before update on public.files
  for each row execute function public.set_updated_at();

alter table public.files enable row level security;

drop policy if exists "files_select_own" on public.files;
create policy "files_select_own" on public.files
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "files_insert_own" on public.files;
create policy "files_insert_own" on public.files
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "files_update_own" on public.files;
create policy "files_update_own" on public.files
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "files_delete_own" on public.files;
create policy "files_delete_own" on public.files
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.files to authenticated;

-- Full-text search with highlighted snippets. The explicit owner keeps it
-- safe for the background worker, which bypasses RLS.
drop function if exists public.search_files(text, integer);
create or replace function public.search_files(query text, owner uuid, max_results integer default 10)
returns table (id uuid, name text, kind text, created_at timestamptz, snippet text, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    f.id,
    f.name,
    f.kind,
    f.created_at,
    ts_headline(
      'simple',
      left(coalesce(f.content, ''), 200000),
      websearch_to_tsquery('simple', query),
      'MaxWords=40, MinWords=15, MaxFragments=2, StartSel=«, StopSel=»'
    ) as snippet,
    ts_rank(f.search, websearch_to_tsquery('simple', query)) as rank
  from public.files f
  where f.user_id = owner
    and f.status = 'ready'
    and (f.search @@ websearch_to_tsquery('simple', query) or f.name ilike '%' || query || '%')
  order by rank desc, f.created_at desc
  limit least(greatest(max_results, 1), 25);
$$;

grant execute on function public.search_files(text, uuid, integer) to authenticated, service_role;

-- Private bucket; 50 MB matches Supabase's default per-file cap.
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "files_bucket_select_own" on storage.objects;
create policy "files_bucket_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "files_bucket_insert_own" on storage.objects;
create policy "files_bucket_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "files_bucket_update_own" on storage.objects;
create policy "files_bucket_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "files_bucket_delete_own" on storage.objects;
create policy "files_bucket_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- 6. Live activity: one row each time Jarvis uses a tool, tagged with the
-- network node it belongs to (browser, files, gmail, agent:image, …).
-- -----------------------------------------------------------------------------

create table if not exists public.tool_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tool text not null check (char_length(tool) <= 64),
  node text not null check (char_length(node) <= 64),
  status text not null check (status in ('done', 'error')),
  label text check (char_length(label) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists tool_events_user_created_idx on public.tool_events (user_id, created_at desc);

alter table public.tool_events enable row level security;

drop policy if exists "tool_events_select_own" on public.tool_events;
create policy "tool_events_select_own" on public.tool_events
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "tool_events_insert_own" on public.tool_events;
create policy "tool_events_insert_own" on public.tool_events
  for insert to authenticated with check ((select auth.uid()) = user_id);

grant select, insert on public.tool_events to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Workflows: multi-step jobs planned by Jarvis and run by specialist agents
-- in a background worker. All state lives here, so runs survive restarts.
-- -----------------------------------------------------------------------------

create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  title text not null default 'New workflow' check (char_length(title) <= 200),
  request text not null check (char_length(request) between 1 and 8000),
  -- ask_each: approve every step · ask_publish: approve before anything goes out · auto: no approvals
  mode text not null default 'ask_publish' check (mode in ('ask_each', 'ask_publish', 'auto')),
  status text not null default 'planning' check (
    status in ('planning', 'awaiting_plan_approval', 'queued', 'running', 'waiting', 'awaiting_approval', 'completed', 'failed', 'cancelled')
  ),
  file_ids uuid[] not null default '{}',
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  summary text check (char_length(summary) <= 4000),
  error text check (char_length(error) <= 2000),
  -- Worker lease: a run is owned by one worker at a time.
  locked_by text,
  locked_until timestamptz,
  -- When a waiting run (e.g. a scheduled post) may continue.
  run_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists workflows_user_created_idx on public.workflows (user_id, created_at desc);
create index if not exists workflows_runnable_idx on public.workflows (status, run_after)
  where status in ('planning', 'queued', 'running', 'waiting');

drop trigger if exists workflows_set_updated_at on public.workflows;
create trigger workflows_set_updated_at
  before update on public.workflows
  for each row execute function public.set_updated_at();

create table if not exists public.workflow_steps (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references public.workflows (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  position integer not null check (position >= 0),
  agent text not null check (agent in ('image', 'copywriter', 'research', 'publisher', 'assistant')),
  title text not null check (char_length(title) <= 200),
  instructions text not null check (char_length(instructions) <= 8000),
  -- none: runs straight through · review: user reviews the result · confirm: user approves before it runs
  approval text not null default 'none' check (approval in ('none', 'review', 'confirm')),
  status text not null default 'pending' check (
    status in ('pending', 'running', 'awaiting_approval', 'completed', 'failed', 'skipped')
  ),
  run_at timestamptz,
  feedback text check (char_length(feedback) <= 4000),
  attempts integer not null default 0,
  -- { text, files: [{ id, name, kind }], links: [string], tools: [...], confirmed }
  output jsonb not null default '{}'::jsonb,
  error text check (char_length(error) <= 2000),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workflow_id, position)
);

create index if not exists workflow_steps_workflow_idx on public.workflow_steps (workflow_id, position);
create index if not exists workflow_steps_user_status_idx on public.workflow_steps (user_id, status);

drop trigger if exists workflow_steps_set_updated_at on public.workflow_steps;
create trigger workflow_steps_set_updated_at
  before update on public.workflow_steps
  for each row execute function public.set_updated_at();

alter table public.workflows enable row level security;
alter table public.workflow_steps enable row level security;

-- Users read their workflows and change them through the app's API
-- (approve, edit, cancel). The worker uses the service role.
drop policy if exists "workflows_select_own" on public.workflows;
create policy "workflows_select_own" on public.workflows
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "workflows_insert_own" on public.workflows;
create policy "workflows_insert_own" on public.workflows
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "workflows_update_own" on public.workflows;
create policy "workflows_update_own" on public.workflows
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "workflows_delete_own" on public.workflows;
create policy "workflows_delete_own" on public.workflows
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "workflow_steps_select_own" on public.workflow_steps;
create policy "workflow_steps_select_own" on public.workflow_steps
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "workflow_steps_update_own" on public.workflow_steps;
create policy "workflow_steps_update_own" on public.workflow_steps
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.workflows to authenticated;
grant select, update on public.workflow_steps to authenticated;

-- Workflow templates the user saved from their own workflows. Built-in
-- templates ship with the app and are not stored here.
create table if not exists public.workflow_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  mode text not null default 'ask_publish' check (mode in ('ask_each', 'ask_publish', 'auto')),
  -- [{ agent, title, instructions }]
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  apps text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workflow_templates_user_idx on public.workflow_templates (user_id, created_at desc);

drop trigger if exists workflow_templates_set_updated_at on public.workflow_templates;
create trigger workflow_templates_set_updated_at
  before update on public.workflow_templates
  for each row execute function public.set_updated_at();

alter table public.workflow_templates enable row level security;

drop policy if exists "workflow_templates_all_own" on public.workflow_templates;
create policy "workflow_templates_all_own" on public.workflow_templates
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.workflow_templates to authenticated;

-- Workflow schedules: run a workflow at a set time or on repeat. Each run
-- creates a normal workflow. The worker claims due schedules by moving
-- next_run_at forward first, so an occurrence never runs twice.
create table if not exists public.workflow_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  -- { kind: once|daily|weekdays|weekly|monthly|hourly, time, days, day, every, at }
  rule jsonb not null,
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  mode text not null default 'ask_publish' check (mode in ('ask_each', 'ask_publish', 'auto')),
  -- What runs: fixed steps ([{ agent, title, instructions }]) or a request Jarvis plans each time.
  steps jsonb,
  request text check (char_length(request) <= 8000),
  file_ids uuid[] not null default '{}',
  enabled boolean not null default true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_workflow_id uuid references public.workflows (id) on delete set null,
  last_error text check (char_length(last_error) <= 1000),
  run_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (steps is not null or request is not null)
);

create index if not exists workflow_schedules_due_idx on public.workflow_schedules (next_run_at) where enabled;
create index if not exists workflow_schedules_user_idx on public.workflow_schedules (user_id, created_at desc);

drop trigger if exists workflow_schedules_set_updated_at on public.workflow_schedules;
create trigger workflow_schedules_set_updated_at
  before update on public.workflow_schedules
  for each row execute function public.set_updated_at();

alter table public.workflow_schedules enable row level security;

drop policy if exists "workflow_schedules_all_own" on public.workflow_schedules;
create policy "workflow_schedules_all_own" on public.workflow_schedules
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.workflow_schedules to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Account context: a compact, regularly refreshed snapshot of each
-- connected app (latest emails, upcoming events, recent posts…), so Jarvis
-- can answer about them instantly. Written by the server only.
-- -----------------------------------------------------------------------------

create table if not exists public.app_snapshots (
  user_id uuid not null references auth.users (id) on delete cascade,
  app text not null check (char_length(app) <= 64),
  -- { name, summary, profile, sections: [{ title, items: [{…}] }] }
  data jsonb not null default '{}'::jsonb,
  summary text not null default '' check (char_length(summary) <= 500),
  -- What's new since the previous sync, e.g. ["New email from Sam: Invoice"]
  changes jsonb not null default '[]'::jsonb,
  error text check (char_length(error) <= 1000),
  synced_at timestamptz not null default now(),
  changed_at timestamptz,
  primary key (user_id, app)
);

alter table public.app_snapshots enable row level security;

drop policy if exists "app_snapshots_select_own" on public.app_snapshots;
create policy "app_snapshots_select_own" on public.app_snapshots
  for select to authenticated using ((select auth.uid()) = user_id);

grant select on public.app_snapshots to authenticated;

-- Atomically lease the next runnable workflow to a worker. Expired leases
-- (a crashed worker) become claimable again.
create or replace function public.claim_workflow(worker text, lease_seconds integer default 120)
returns setof public.workflows
language sql
security definer
set search_path = ''
as $$
  update public.workflows w
     set locked_by = worker,
         locked_until = now() + make_interval(secs => lease_seconds)
   where w.id = (
     select id from public.workflows
      where status in ('planning', 'queued', 'running', 'waiting')
        and (run_after is null or run_after <= now())
        and (locked_until is null or locked_until < now())
      order by created_at
      limit 1
      for update skip locked
   )
  returning w.*;
$$;

revoke all on function public.claim_workflow(text, integer) from public, anon, authenticated;
grant execute on function public.claim_workflow(text, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 8. Realtime: stream changes to the signed-in user's browser (live network
-- view, workflow progress, notifications). Realtime applies the select
-- policies above, so users only receive their own rows.
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach t in array array['messages', 'tool_events', 'workflows', 'workflow_steps', 'app_snapshots'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

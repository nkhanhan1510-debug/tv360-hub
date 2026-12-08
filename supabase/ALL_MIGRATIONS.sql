-- ALL_MIGRATIONS.sql: paste into Supabase Dashboard -> SQL Editor -> Run, once, on a fresh project.
-- Concatenation of migrations 0001..0008 (all idempotent).

-- ===== 0001_schema.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0001 schema
--
-- Contract with the frontend (src/data/supabaseAdapter.ts):
--   * table name   = snake_case(collection name)      busySlots -> busy_slots
--   * column name  = snake_case(camelCase field)      startAt   -> start_at
--   * only TOP-LEVEL keys are converted; nested objects/arrays are stored as jsonb untouched
--     (checklist, conflict_details, mapping, stats, before, after keep camelCase inside).
--   * ids are generated client-side with crypto.randomUUID() -> uuid primary keys.
--     Exceptions: app_settings.id = 'app' (text), activity_logs.entity_id (text, may be 'backup').
--   * every field of the TS type MUST have a column, otherwise PostgREST rejects the insert.
--   * the adapter sends `undefined` as null, so optional fields are nullable; fields that are
--     required in the TS types are NOT NULL with a default.
--   * arrays of ids (channelIds, defaultPlatformIds, ...) -> uuid[].
--
-- Foreign keys: the client persists writes fire-and-forget (parallel HTTP requests), so a child
-- row can reach the DB before its parent when both are created in the same user action
-- (match + assignment, competition + season, import batch AFTER its matches, ...).
-- Therefore 0001 only declares FKs to parents that always exist BEFORE the child is created
-- (staff, catalogs, competitions). Parent/child pairs created in the same action are linked by
-- "soft cascade" triggers below (deleting a parent cleans its children) instead of FKs.
-- Once the adapter serialises writes per user action, the soft FKs can be turned into real ones.
-- =====================================================================

-- gen_random_uuid() is built into Postgres >= 13 (Supabase runs 15+), no extension needed.

-- ---------- helpers ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- =====================================================================
-- Catalogs
-- =====================================================================
create table if not exists public.sports (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text,
  event_kind text not null default 'head_to_head' check (event_kind in ('head_to_head', 'individual', 'race')),
  default_duration_min integer not null default 120 check (default_duration_min > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.broadcast_channels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text,
  note text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.social_platforms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text,
  page_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.task_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text,
  color text not null default '#6B7280',
  deadline_anchor text not null default 'start' check (deadline_anchor in ('start', 'end')),
  deadline_offset_min integer not null default 0,
  default_platform_ids uuid[] not null default '{}',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assignment_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) on delete cascade,
  name text not null,
  short_name text,
  logo_url text,
  country text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists participants_sport_id_idx on public.participants (sport_id);

-- =====================================================================
-- Competitions
-- =====================================================================
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) on delete restrict,
  name text not null,
  short_name text not null,
  group_name text,
  logo_url text,
  primary_color text not null default '#E30613',
  secondary_color text,
  description text,
  default_duration_min integer check (default_duration_min is null or default_duration_min > 0),
  default_channel_ids uuid[] not null default '{}',
  default_platform_ids uuid[] not null default '{}',
  license_status text not null default 'active' check (license_status in ('active', 'expired', 'upcoming')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists competitions_sport_id_idx on public.competitions (sport_id);

create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null, -- soft FK -> competitions (created in the same action, see header)
  name text not null,
  start_date date not null,
  end_date date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists seasons_competition_id_idx on public.seasons (competition_id);

create table if not exists public.stages (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null, -- soft FK -> seasons (season clone creates both at once)
  name text not null,
  kind text not null default 'group' check (kind in ('group', 'round', 'race', 'other')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists stages_season_id_idx on public.stages (season_id);

create table if not exists public.competition_links (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null, -- soft FK -> competitions
  season_id uuid,               -- soft FK -> seasons
  title text not null,
  kind text not null default 'other' check (kind in ('brand_assets', 'content_archive', 'guideline', 'template', 'other')),
  url text not null,
  note text,
  is_active boolean not null default true,
  updated_by uuid, -- FK added below (staff)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists competition_links_competition_id_idx on public.competition_links (competition_id);

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null, -- soft FK -> competitions
  stage_id uuid,                -- soft FK -> stages
  task_type_id uuid not null references public.task_types (id) on delete cascade,
  is_default_selected boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists task_templates_competition_id_idx on public.task_templates (competition_id);

-- =====================================================================
-- Staff
-- =====================================================================
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique, -- auth.users.id, filled automatically on first login (see 0002)
  full_name text not null,
  display_name text not null,
  email text, -- MUST equal the login email (Google / password) of this person
  phone text,
  avatar_url text,
  color text not null default '#6B7280',
  system_role text not null default 'producer' check (system_role in ('admin', 'manager', 'producer', 'viewer')),
  max_matches_per_week integer not null default 8 check (max_matches_per_week >= 0),
  status text not null default 'active' check (status in ('active', 'on_leave', 'left')),
  preferred_competition_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_display_name_key unique (display_name)
);
-- one staff row per login email (empty emails allowed for many rows)
create unique index if not exists staff_email_lower_key on public.staff (lower(email)) where email is not null and email <> '';

alter table public.competition_links
  drop constraint if exists competition_links_updated_by_fkey,
  add constraint competition_links_updated_by_fkey foreign key (updated_by) references public.staff (id) on delete set null;

-- Telegram / email contact info for reminders (not a frontend collection; edited via SQL or a future UI).
create table if not exists public.staff_contacts (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  telegram_chat_id text,
  email_opt_in boolean not null default true,
  telegram_opt_in boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Schedule
-- =====================================================================
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  source text not null default 'xlsx',
  mapping jsonb,
  stats jsonb not null default '{}'::jsonb,
  created_match_ids uuid[],
  created_assignment_ids uuid[],
  created_task_ids uuid[],
  created_by uuid references public.staff (id) on delete set null,
  reverted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.import_mappings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  mapping jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions (id) on delete restrict,
  season_id uuid,           -- soft FK -> seasons
  stage_id uuid,            -- soft FK -> stages (import creates stages in the same action)
  home_participant_id uuid, -- soft FK -> participants (import creates participants in the same action)
  away_participant_id uuid,
  title text not null,
  start_at timestamptz not null,
  duration_min integer not null default 120 check (duration_min > 0),
  -- NOTE: no generated end_at column on purpose: rows read back would contain endAt, and a backup
  -- restore (insert/update of full rows) would then fail on the generated column. Use
  -- start_at + duration_min * interval '1 minute' (see index below).
  buffer_before_min integer not null default 0 check (buffer_before_min >= 0),
  buffer_after_min integer not null default 0 check (buffer_after_min >= 0),
  channel_ids uuid[] not null default '{}',
  platform_ids uuid[] not null default '{}',
  required_staff integer not null default 1 check (required_staff >= 0),
  priority text not null default 'normal' check (priority in ('normal', 'high', 'big')),
  status text not null default 'scheduled' check (status in ('scheduled', 'confirmed', 'live', 'finished', 'postponed', 'cancelled')),
  note text,
  source text not null default 'manual' check (source in ('manual', 'import', 'seed')),
  source_file_name text,
  import_batch_id uuid, -- soft FK -> import_batches (the batch row is inserted AFTER its matches)
  created_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists matches_start_at_idx on public.matches (start_at);
create index if not exists matches_competition_id_idx on public.matches (competition_id);
create index if not exists matches_competition_start_idx on public.matches (competition_id, start_at);
create index if not exists matches_import_batch_id_idx on public.matches (import_batch_id) where import_batch_id is not null;

create table if not exists public.busy_slots (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  kind text not null default 'personal' check (kind in ('personal', 'leave', 'sick', 'other')),
  reason text,
  recurrence_rule text,
  is_late boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at > start_at)
);
create index if not exists busy_slots_staff_id_idx on public.busy_slots (staff_id);
create index if not exists busy_slots_staff_start_idx on public.busy_slots (staff_id, start_at);
create index if not exists busy_slots_start_at_idx on public.busy_slots (start_at);

create table if not exists public.availability_confirmations (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  week_start date not null, -- Monday (VN local)
  confirmed_at timestamptz not null default now(),
  is_late boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- not unique on purpose: the client may re-confirm a week by inserting again
create index if not exists availability_confirmations_staff_week_idx on public.availability_confirmations (staff_id, week_start);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null, -- soft FK -> matches (match + assignment are created in the same action)
  staff_id uuid not null references public.staff (id) on delete cascade,
  role_id uuid not null references public.assignment_roles (id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'published', 'completed', 'reassigned', 'cancelled')),
  has_conflict boolean not null default false,
  conflict_details jsonb, -- ConflictIssue[] (camelCase keys inside)
  override_reason text,
  overridden_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assignments_match_id_idx on public.assignments (match_id);
create index if not exists assignments_staff_id_idx on public.assignments (staff_id);
-- rule C: a person can hold only one ACTIVE assignment per match (history rows are kept)
create unique index if not exists assignments_match_staff_active_key
  on public.assignments (match_id, staff_id)
  where status not in ('cancelled', 'reassigned');

create table if not exists public.shift_swap_requests (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null, -- soft FK -> assignments
  from_staff_id uuid not null references public.staff (id) on delete cascade,
  to_staff_id uuid not null references public.staff (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'approved', 'cancelled')),
  note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shift_swap_requests_assignment_id_idx on public.shift_swap_requests (assignment_id);
create index if not exists shift_swap_requests_from_idx on public.shift_swap_requests (from_staff_id);
create index if not exists shift_swap_requests_to_idx on public.shift_swap_requests (to_staff_id);

create table if not exists public.schedule_publications (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  published_by uuid references public.staff (id) on delete set null,
  published_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists schedule_publications_week_start_idx on public.schedule_publications (week_start);

-- =====================================================================
-- Production
-- =====================================================================
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  match_id uuid, -- soft FK -> matches (tasks are generated together with the match)
  competition_id uuid references public.competitions (id) on delete set null,
  task_type_id uuid references public.task_types (id) on delete set null,
  title text not null,
  assignee_id uuid references public.staff (id) on delete set null,
  deadline_at timestamptz,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'review', 'needs_fix', 'done', 'skipped')),
  note text,
  asset_url text,
  checklist jsonb not null default '[]'::jsonb, -- ChecklistItem[] {id,text,done}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_match_id_idx on public.tasks (match_id);
create index if not exists tasks_assignee_id_idx on public.tasks (assignee_id);
create index if not exists tasks_competition_id_idx on public.tasks (competition_id);
create index if not exists tasks_deadline_at_idx on public.tasks (deadline_at);

create table if not exists public.publishing_records (
  id uuid primary key default gen_random_uuid(),
  match_id uuid, -- soft FK -> matches
  task_id uuid,  -- soft FK -> tasks
  title text not null,
  content_type text,
  platform_id uuid references public.social_platforms (id) on delete set null,
  page_name text,
  owner_id uuid references public.staff (id) on delete set null,
  scheduled_at timestamptz,
  published_at timestamptz,
  status text not null default 'unscheduled' check (status in ('unscheduled', 'scheduled', 'published', 'error', 'removed', 'cancelled')),
  post_url text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists publishing_records_match_id_idx on public.publishing_records (match_id);
create index if not exists publishing_records_task_id_idx on public.publishing_records (task_id);
create index if not exists publishing_records_owner_id_idx on public.publishing_records (owner_id);

-- =====================================================================
-- System
-- =====================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.staff (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

-- delivery log for reminders (Edge Function). dedupe_key + channel is unique => idempotent sends.
create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.notifications (id) on delete set null,
  staff_id uuid references public.staff (id) on delete cascade,
  dedupe_key text not null, -- e.g. 'daily:<staffId>:2026-09-25', 'shift:<assignmentId>:<startAt>'
  channel text not null check (channel in ('in_app', 'email', 'telegram')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_deliveries_dedupe_key unique (dedupe_key, channel)
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.staff (id) on delete set null,
  entity text not null,     -- collection name (camelCase, e.g. 'busySlots')
  entity_id text not null,  -- usually a uuid, but free text is used too (e.g. 'backup', 'app')
  action text not null,
  before jsonb,
  after jsonb,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists activity_logs_created_at_idx on public.activity_logs (created_at desc);
create index if not exists activity_logs_entity_idx on public.activity_logs (entity, entity_id);
create index if not exists activity_logs_actor_idx on public.activity_logs (actor_id);

-- single row, id = 'app'
create table if not exists public.app_settings (
  id text primary key default 'app',
  max_parallel_matches integer not null default 2 check (max_parallel_matches >= 1),
  busy_deadline_weekday integer not null default 0 check (busy_deadline_weekday between 0 and 6),
  busy_deadline_hour integer not null default 20 check (busy_deadline_hour between 0 and 23),
  reminder_hour integer not null default 8 check (reminder_hour between 0 and 23),
  reminder_before_min integer not null default 60 check (reminder_before_min >= 0),
  min_rest_hours numeric not null default 0 check (min_rest_hours >= 0),
  high_workload_pct numeric not null default 30,
  require_swap_approval boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values ('app') on conflict (id) do nothing;

-- =====================================================================
-- updated_at triggers
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants',
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates', 'staff', 'staff_contacts',
    'import_batches', 'import_mappings', 'matches', 'busy_slots', 'availability_confirmations', 'assignments',
    'shift_swap_requests', 'schedule_publications', 'tasks', 'publishing_records', 'notifications',
    'notification_deliveries', 'activity_logs', 'app_settings'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- =====================================================================
-- Soft cascades (replace FKs that would race with fire-and-forget client writes)
-- SECURITY DEFINER so cleanup works regardless of the caller's RLS rights on child tables.
-- Deleting children that the client already deleted is a harmless no-op.
-- =====================================================================
create or replace function public.soft_cascade_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  case tg_table_name
    when 'competitions' then
      delete from public.seasons where competition_id = old.id;
      delete from public.competition_links where competition_id = old.id;
      delete from public.task_templates where competition_id = old.id;
    when 'seasons' then
      delete from public.stages where season_id = old.id;
      update public.competition_links set season_id = null where season_id = old.id;
      update public.matches set season_id = null where season_id = old.id;
    when 'stages' then
      delete from public.task_templates where stage_id = old.id;
      update public.matches set stage_id = null where stage_id = old.id;
    when 'participants' then
      update public.matches set home_participant_id = null where home_participant_id = old.id;
      update public.matches set away_participant_id = null where away_participant_id = old.id;
    when 'matches' then
      delete from public.assignments where match_id = old.id;
      delete from public.tasks where match_id = old.id;
      update public.publishing_records set match_id = null where match_id = old.id;
    when 'assignments' then
      delete from public.shift_swap_requests where assignment_id = old.id;
    when 'tasks' then
      update public.publishing_records set task_id = null where task_id = old.id;
    when 'import_batches' then
      update public.matches set import_batch_id = null where import_batch_id = old.id;
    else null;
  end case;
  return old;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['competitions', 'seasons', 'stages', 'participants', 'matches', 'assignments', 'tasks', 'import_batches'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_soft_cascade', t);
    execute format('create trigger %I after delete on public.%I for each row execute function public.soft_cascade_delete()', t || '_soft_cascade', t);
  end loop;
end;
$$;

-- ===== 0002_rls.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0002 Row Level Security
--
-- Identity: a logged-in user is mapped to a staff row by
--   staff.auth_user_id = auth.uid()   OR   lower(staff.email) = lower(auth.jwt() ->> 'email')
-- (the frontend AuthContext uses the same rule). staff.email MUST equal the login email.
--
-- Helper names: `current_role` is a reserved SQL keyword (built-in CURRENT_ROLE), so the role
-- helper is called public.current_staff_role().
--
-- Matrix (mirrors src/auth/permissions.ts + what the pages actually write):
--   select           : every authenticated user with an active staff row (except notifications)
--   catalogs         : admin; manager may INSERT/DELETE participants & broadcast_channels (import + undo)
--   competitions, seasons, stages, competition_links, task_templates : admin + manager
--   staff            : admin; manager may update (e.g. preferred competitions) but not role/email/auth link
--   matches, import_batches, import_mappings, schedule_publications, app_settings : admin + manager
--   assignments      : admin + manager; the assigned producer may refresh conflict fields of own rows;
--                      a producer may take over a shift through a swap request (see guard trigger)
--   shift_swap_requests : requester inserts; requester / target / managers update
--   busy_slots, availability_confirmations : owner or admin/manager
--   tasks            : admin/manager or assignee; publishing_records : admin/manager or owner
--   notifications    : recipient select/update/delete; insert by any authenticated staff
--   activity_logs    : insert by any authenticated staff (actor = self or null); select all; no update/delete
--   staff_contacts, notification_deliveries : admin (and own contact row); service role bypasses RLS
-- =====================================================================

-- ---------- helpers (SECURITY DEFINER: read staff without recursing into staff RLS) ----------
create or replace function public.current_staff()
returns public.staff
language sql
stable
security definer
set search_path = public
as $$
  select s.*
  from public.staff s
  where s.status <> 'left'
    and (
      (s.auth_user_id is not null and s.auth_user_id = auth.uid())
      or (coalesce(s.email, '') <> '' and lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    )
  order by (s.auth_user_id = auth.uid()) desc nulls last
  limit 1;
$$;

create or replace function public.current_staff_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$ select (public.current_staff()).id; $$;

create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = public
as $$ select (public.current_staff()).system_role; $$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select coalesce(public.current_staff_role() = 'admin', false); $$;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select coalesce(public.current_staff_role() in ('admin', 'manager'), false); $$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.current_staff_id() is not null; $$;

grant execute on function public.current_staff(), public.current_staff_id(), public.current_staff_role(),
  public.is_admin(), public.is_manager(), public.is_staff() to authenticated;

-- ---------- link auth.users -> staff.auth_user_id automatically ----------
create or replace function public.link_staff_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null then
    update public.staff
       set auth_user_id = new.id
     where auth_user_id is null
       and coalesce(email, '') <> ''
       and lower(email) = lower(new.email);
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_link_staff on auth.users;
create trigger on_auth_user_created_link_staff
  after insert or update of email on auth.users
  for each row execute function public.link_staff_auth_user();

-- when admin sets/changes a staff email, link an existing auth user with that email
create or replace function public.staff_link_existing_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if tg_op = 'UPDATE' and lower(coalesce(new.email, '')) = lower(coalesce(old.email, '')) then
    -- email unchanged: StaffForm always re-sends authUserId from its (possibly stale) copy -> keep the link
    new.auth_user_id := coalesce(new.auth_user_id, old.auth_user_id);
  elsif coalesce(new.email, '') <> '' then
    new.auth_user_id := coalesce(
      (select u.id from auth.users u where lower(u.email) = lower(new.email) limit 1),
      case when tg_op = 'INSERT' then new.auth_user_id end
    );
  else
    new.auth_user_id := null; -- email removed
  end if;
  return new;
end;
$$;

drop trigger if exists staff_link_existing_auth_user on public.staff;
create trigger staff_link_existing_auth_user
  before insert or update on public.staff
  for each row execute function public.staff_link_existing_auth_user();

-- ---------- enable RLS everywhere ----------
do $$
declare t text;
begin
  foreach t in array array[
    'sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants',
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates', 'staff', 'staff_contacts',
    'import_batches', 'import_mappings', 'matches', 'busy_slots', 'availability_confirmations', 'assignments',
    'shift_swap_requests', 'schedule_publications', 'tasks', 'publishing_records', 'notifications',
    'notification_deliveries', 'activity_logs', 'app_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------- generic policies ----------
-- read: any staff (except notifications / deliveries / contacts handled below)
do $$
declare t text;
begin
  foreach t in array array[
    'sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants',
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates', 'staff',
    'import_batches', 'import_mappings', 'matches', 'busy_slots', 'availability_confirmations', 'assignments',
    'shift_swap_requests', 'schedule_publications', 'tasks', 'publishing_records', 'activity_logs', 'app_settings'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff())', t || '_select', t);
  end loop;
end;
$$;

-- write by admin only (catalogs)
do $$
declare t text;
begin
  foreach t in array array['sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin_write', t);
  end loop;
end;
$$;

-- import (manager) creates missing teams / channels and removes them on undo
do $$
declare t text;
begin
  foreach t in array array['participants', 'broadcast_channels'] loop
    execute format('drop policy if exists %I on public.%I', t || '_manager_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_manager())', t || '_manager_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_manager_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_manager())', t || '_manager_delete', t);
  end loop;
end;
$$;

-- write by admin + manager
do $$
declare t text;
begin
  foreach t in array array[
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates',
    'matches', 'import_batches', 'import_mappings', 'schedule_publications', 'app_settings'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_manager_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())', t || '_manager_write', t);
  end loop;
end;
$$;

-- ---------- staff ----------
drop policy if exists staff_admin_write on public.staff;
create policy staff_admin_write on public.staff
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists staff_manager_update on public.staff;
create policy staff_manager_update on public.staff
  for update to authenticated using (public.is_manager()) with check (public.is_manager());

-- managers (non-admin) may not change identity / privilege columns
create or replace function public.staff_guard_manager_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_admin() then
    if new.system_role is distinct from old.system_role
       or new.email is distinct from old.email
       or new.auth_user_id is distinct from old.auth_user_id then
      raise exception 'Chỉ Admin được đổi vai trò, email hoặc liên kết tài khoản của thành viên';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists staff_guard_manager_update on public.staff;
drop trigger if exists staff_zz_guard_manager_update on public.staff;
-- named zz_ so it fires AFTER staff_link_existing_auth_user (BEFORE triggers fire alphabetically)
create trigger staff_zz_guard_manager_update
  before update on public.staff
  for each row execute function public.staff_guard_manager_update();

-- ---------- staff_contacts (Telegram chat id, opt-ins) ----------
drop policy if exists staff_contacts_select on public.staff_contacts;
create policy staff_contacts_select on public.staff_contacts
  for select to authenticated using (public.is_admin() or staff_id = public.current_staff_id());
drop policy if exists staff_contacts_write on public.staff_contacts;
create policy staff_contacts_write on public.staff_contacts
  for all to authenticated
  using (public.is_admin() or staff_id = public.current_staff_id())
  with check (public.is_admin() or staff_id = public.current_staff_id());

-- ---------- busy_slots / availability_confirmations : owner or admin/manager ----------
do $$
declare t text;
begin
  foreach t in array array['busy_slots', 'availability_confirmations'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_manager() or staff_id = public.current_staff_id())
         with check (public.is_manager() or staff_id = public.current_staff_id())',
      t || '_owner_write', t);
  end loop;
end;
$$;

-- ---------- assignments ----------
drop policy if exists assignments_manager_write on public.assignments;
create policy assignments_manager_write on public.assignments
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

-- a producer whose busy slot changed re-checks conflicts of OWN assignments (assignmentActions.recheckStaffAssignments)
-- and, in a swap without manager approval, marks the giver's assignment 'reassigned'
drop policy if exists assignments_self_update on public.assignments;
create policy assignments_self_update on public.assignments
  for update to authenticated
  using (
    public.is_staff() and (
      staff_id = public.current_staff_id()
      or exists (
        select 1 from public.shift_swap_requests r
        where r.assignment_id = assignments.id
          and r.to_staff_id = public.current_staff_id()
          and r.status in ('pending', 'accepted', 'approved')
      )
    )
  )
  with check (public.is_staff());

-- swap without approval: the target producer inserts the new assignment for himself
drop policy if exists assignments_swap_insert on public.assignments;
create policy assignments_swap_insert on public.assignments
  for insert to authenticated
  with check (
    staff_id = public.current_staff_id()
    and exists (
      select 1
      from public.shift_swap_requests r
      join public.assignments old_a on old_a.id = r.assignment_id
      where r.to_staff_id = public.current_staff_id()
        and old_a.match_id = assignments.match_id
        and r.status in ('pending', 'accepted', 'approved')
    )
    and not coalesce((select require_swap_approval from public.app_settings where id = 'app'), true)
  );

-- column-level guard for non-managers (RLS cannot restrict columns)
create or replace function public.assignments_guard_non_manager()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- SQL editor / service role (auth.role() null or 'service_role') and managers are unrestricted
  if coalesce(auth.role(), '') <> 'authenticated' or public.is_manager() then
    return new;
  end if;
  if new.match_id is distinct from old.match_id
     or new.staff_id is distinct from old.staff_id
     or new.role_id is distinct from old.role_id then
    raise exception 'Bạn không có quyền sửa phân công này';
  end if;
  if new.status is distinct from old.status then
    -- only allowed: giver's assignment -> reassigned through an open swap request to the current user
    if not (new.status = 'reassigned' and exists (
      select 1 from public.shift_swap_requests r
      where r.assignment_id = old.id
        and r.to_staff_id = public.current_staff_id()
        and r.status in ('pending', 'accepted', 'approved')
    )) then
      raise exception 'Bạn không có quyền đổi trạng thái phân công';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists assignments_guard_non_manager on public.assignments;
create trigger assignments_guard_non_manager
  before update on public.assignments
  for each row execute function public.assignments_guard_non_manager();

-- ---------- shift_swap_requests ----------
drop policy if exists shift_swap_requests_manager_write on public.shift_swap_requests;
create policy shift_swap_requests_manager_write on public.shift_swap_requests
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

drop policy if exists shift_swap_requests_insert_own on public.shift_swap_requests;
create policy shift_swap_requests_insert_own on public.shift_swap_requests
  for insert to authenticated
  with check (
    from_staff_id = public.current_staff_id()
    and exists (select 1 from public.assignments a where a.id = assignment_id and a.staff_id = from_staff_id)
  );

drop policy if exists shift_swap_requests_update_party on public.shift_swap_requests;
create policy shift_swap_requests_update_party on public.shift_swap_requests
  for update to authenticated
  using (public.current_staff_id() in (from_staff_id, to_staff_id))
  with check (public.current_staff_id() in (from_staff_id, to_staff_id));

-- ---------- tasks : admin/manager or assignee ----------
drop policy if exists tasks_manager_write on public.tasks;
create policy tasks_manager_write on public.tasks
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

drop policy if exists tasks_assignee_write on public.tasks;
create policy tasks_assignee_write on public.tasks
  for all to authenticated
  using (public.current_staff_role() = 'producer' and assignee_id = public.current_staff_id())
  with check (public.current_staff_role() = 'producer' and assignee_id = public.current_staff_id());

-- ---------- publishing_records : admin/manager or owner ----------
drop policy if exists publishing_records_manager_write on public.publishing_records;
create policy publishing_records_manager_write on public.publishing_records
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

drop policy if exists publishing_records_owner_write on public.publishing_records;
create policy publishing_records_owner_write on public.publishing_records
  for all to authenticated
  using (public.current_staff_role() = 'producer' and owner_id = public.current_staff_id())
  with check (public.current_staff_role() = 'producer' and owner_id = public.current_staff_id());

-- ---------- notifications ----------
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated using (recipient_id = public.current_staff_id());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (recipient_id = public.current_staff_id())
  with check (recipient_id = public.current_staff_id());

-- NotificationsPage lets a user clear his own (read) notifications
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (recipient_id = public.current_staff_id());

drop policy if exists notifications_insert_any on public.notifications;
create policy notifications_insert_any on public.notifications
  for insert to authenticated with check (public.is_staff());

-- ---------- notification_deliveries (written by the Edge Function with the service role) ----------
drop policy if exists notification_deliveries_admin_select on public.notification_deliveries;
create policy notification_deliveries_admin_select on public.notification_deliveries
  for select to authenticated using (public.is_admin());

-- ---------- activity_logs : append-only ----------
drop policy if exists activity_logs_insert on public.activity_logs;
create policy activity_logs_insert on public.activity_logs
  for insert to authenticated
  with check (public.is_staff() and (actor_id is null or actor_id = public.current_staff_id()));
-- no update / delete policies => denied for everyone except the service role

-- ---------- grants ----------
-- Table privileges stay at Supabase defaults; RLS does the filtering. Do NOT revoke from `anon`:
-- the app calls initData() (list every table) BEFORE login; with RLS anon simply gets empty lists
-- and the login page shows. A revoke would turn that into "permission denied" => error screen.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
-- reminder internals are never readable by anon
revoke all on public.staff_contacts, public.notification_deliveries from anon;

-- ===== 0003_realtime_and_audit.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0003 Realtime (+ note about auditing)
--
-- The frontend subscribes to ALL postgres_changes of schema `public` on one channel
-- (src/data/supabaseAdapter.ts -> sb.channel('tv360hub-db')) and reloads the collection whose
-- table name appears in the payload. Every table the UI reads must therefore be in the
-- `supabase_realtime` publication, otherwise other users only see changes after a page reload.
--
-- RLS still applies to realtime: Supabase Realtime filters postgres_changes per subscriber with
-- the subscriber's JWT, so a producer never receives other people's notifications rows.
-- =====================================================================

-- replica identity: needed so DELETE / UPDATE payloads carry the primary key
do $$
declare t text;
begin
  foreach t in array array[
    'sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants',
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates', 'staff',
    'import_batches', 'import_mappings', 'matches', 'busy_slots', 'availability_confirmations', 'assignments',
    'shift_swap_requests', 'schedule_publications', 'tasks', 'publishing_records', 'notifications',
    'activity_logs', 'app_settings'
  ] loop
    execute format('alter table public.%I replica identity default', t);
  end loop;
end;
$$;

-- create the publication if the project does not have it yet (fresh self-hosted installs)
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;

-- add every table used by the UI (skip ones already in the publication)
do $$
declare t text;
begin
  foreach t in array array[
    'sports', 'broadcast_channels', 'social_platforms', 'task_types', 'assignment_roles', 'participants',
    'competitions', 'seasons', 'stages', 'competition_links', 'task_templates', 'staff',
    'import_batches', 'import_mappings', 'matches', 'busy_slots', 'availability_confirmations', 'assignments',
    'shift_swap_requests', 'schedule_publications', 'tasks', 'publishing_records', 'notifications',
    'activity_logs', 'app_settings'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- staff_contacts / notification_deliveries are intentionally NOT published (no UI reads them).

-- =====================================================================
-- Auditing — intentionally NOT implemented as a DB trigger.
--
-- The client already writes activity_logs for every insert/update/delete (src/data/store.ts ->
-- writeLogs, skipped only for activityLogs/notifications) including before/after snapshots, the
-- actor (staff id of the logged-in user) and a free-text note / custom action
-- ('override', 'publish', 'import', 'revert', 'reorder', ...). A server-side trigger would:
--   * duplicate every entry (the UI would show each change twice),
--   * lose the semantic action + note (a trigger only sees INSERT/UPDATE/DELETE),
--   * have no reliable actor for rows written by the service role.
-- The spec asks for "DB trigger để không bỏ sót"; the trade-off chosen here is completeness of
-- meaning over completeness of coverage. Writes made outside the app (SQL editor, service role,
-- Edge Functions) are not logged in activity_logs — they are covered by Postgres/Supabase logs.
--
-- If a hard audit guarantee is required later, enable the template below (it logs ONLY writes
-- that did not come from the app, i.e. requests without a staff identity):
--
--   create or replace function public.audit_row() returns trigger
--   language plpgsql security definer set search_path = public as $fn$
--   begin
--     if public.current_staff_id() is not null then return coalesce(new, old); end if; -- app logs it
--     insert into public.activity_logs (actor_id, entity, entity_id, action, before, after, note)
--     values (null, tg_argv[0], coalesce(new.id, old.id)::text, lower(tg_op),
--             case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
--             case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
--             'Ghi ngoài ứng dụng (' || coalesce(auth.role(), 'unknown') || ')');
--     return coalesce(new, old);
--   end; $fn$;
--   -- create trigger matches_audit after insert or update or delete on public.matches
--   --   for each row execute function public.audit_row('matches');
-- =====================================================================

-- ===== 0004_brand_assets_storage.sql =====
-- =====================================================================
-- 0004 Storage bucket `brand-assets` (competition avatars / brand images)
-- Public read (images are shown on posters/news); write restricted to admin/manager via
-- public.is_manager() (defined in 0002_rls.sql: admin OR manager).
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-assets', 'brand-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists brand_assets_read on storage.objects;
create policy brand_assets_read on storage.objects for select to public
  using (bucket_id = 'brand-assets');

drop policy if exists brand_assets_insert on storage.objects;
create policy brand_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-assets' and public.is_manager());

drop policy if exists brand_assets_update on storage.objects;
create policy brand_assets_update on storage.objects for update to authenticated
  using (bucket_id = 'brand-assets' and public.is_manager())
  with check (bucket_id = 'brand-assets' and public.is_manager());

drop policy if exists brand_assets_delete on storage.objects;
create policy brand_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'brand-assets' and public.is_manager());

-- ===== 0005_highlights_sync.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0005 Highlights schedule sync (phase 2)
--   * matches: Google Sheet sync columns, priority override, published markers
--   * assignment_roles.code + 4 highlight roles
--   * content_links (links to produced content), RLS, realtime
--   * app_settings.schedule_sync
-- Idempotent: safe to re-run.
-- =====================================================================

-- ---------- matches ----------
alter table public.matches
  add column if not exists sync_key text,
  add column if not exists sheet_row integer,
  add column if not exists sheet_hot boolean not null default false,
  add column if not exists priority_override text,
  add column if not exists sheet_meta jsonb,
  add column if not exists sheet_missing_at timestamptz,
  add column if not exists published_at timestamptz,
  add column if not exists published_by uuid references public.staff (id) on delete set null;

alter table public.matches drop constraint if exists matches_source_check;
alter table public.matches
  add constraint matches_source_check check (source in ('manual', 'import', 'seed', 'sheet'));

alter table public.matches drop constraint if exists matches_priority_override_check;
alter table public.matches
  add constraint matches_priority_override_check
  check (priority_override is null or priority_override in ('normal', 'high', 'big'));

-- hard guard against two clients creating the same sheet row concurrently
create unique index if not exists matches_sync_key_key on public.matches (sync_key) where sync_key is not null;

-- ---------- assignment_roles ----------
alter table public.assignment_roles add column if not exists code text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assignment_roles_code_key') then
    alter table public.assignment_roles add constraint assignment_roles_code_key unique (code);
  end if;
end;
$$;

insert into public.assignment_roles (name, code, sort_order)
select v.name, v.code, v.ord + coalesce((select max(sort_order) + 1 from public.assignment_roles), 0)
from (values
  ('Cut highlight', 'hl_cut', 0),
  ('Key moment FB/YT', 'km_fbyt', 1),
  ('Poster', 'poster', 2),
  ('Key moment TikTok', 'km_tiktok', 3)
) as v (name, code, ord)
on conflict (code) do nothing;

-- ---------- content_links ----------
create table if not exists public.content_links (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('match', 'poster', 'newsletter', 'clip')),
  owner_id uuid not null, -- soft FK (matches / other owners), see 0001 header
  slot text not null,
  url text not null,
  platform text not null default 'other' check (platform in ('facebook', 'youtube', 'tiktok', 'other')),
  thumbnail_url text,
  title text,
  fetched_at timestamptz,
  created_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint content_links_owner_slot_key unique (owner_type, owner_id, slot),
  constraint content_links_url_https check (url ~ '^https://'),
  constraint content_links_thumbnail_https check (thumbnail_url is null or thumbnail_url ~ '^https://')
);
create index if not exists content_links_owner_idx on public.content_links (owner_type, owner_id);

drop trigger if exists content_links_set_updated_at on public.content_links;
create trigger content_links_set_updated_at
  before update on public.content_links
  for each row execute function public.set_updated_at();

-- soft cascade: deleting a match removes its links (same pattern as 0001 soft_cascade_delete)
create or replace function public.content_links_cleanup_on_match_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.content_links where owner_type = 'match' and owner_id = old.id;
  return old;
end;
$$;
drop trigger if exists matches_content_links_cleanup on public.matches;
create trigger matches_content_links_cleanup
  after delete on public.matches
  for each row execute function public.content_links_cleanup_on_match_delete();

-- RLS: staff select; non-viewer insert/update; delete = manager or creator
alter table public.content_links enable row level security;

drop policy if exists content_links_select on public.content_links;
create policy content_links_select on public.content_links
  for select to authenticated using (public.is_staff());

drop policy if exists content_links_insert on public.content_links;
create policy content_links_insert on public.content_links
  for insert to authenticated
  with check (public.is_staff() and public.current_staff_role() <> 'viewer');

drop policy if exists content_links_update on public.content_links;
create policy content_links_update on public.content_links
  for update to authenticated
  using (public.is_staff() and public.current_staff_role() <> 'viewer')
  with check (public.is_staff() and public.current_staff_role() <> 'viewer');

drop policy if exists content_links_delete on public.content_links;
create policy content_links_delete on public.content_links
  for delete to authenticated
  using (public.is_manager() or created_by = public.current_staff_id());

grant select, insert, update, delete on public.content_links to authenticated;
grant select on public.content_links to anon;

-- Audit: intentionally client-side (activity_logs written by store.ts), see 0003 note.

-- realtime
alter table public.content_links replica identity default;
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'content_links'
  ) then
    alter publication supabase_realtime add table public.content_links;
  end if;
end;
$$;

-- ---------- app_settings ----------
alter table public.app_settings add column if not exists schedule_sync jsonb;


-- ---------- assignments: allow one person several roles per match ----------
-- 0001 allowed one ACTIVE assignment per (match, staff); highlight flows need multiple roles.
drop index if exists public.assignments_match_staff_active_key;
create unique index if not exists assignments_match_staff_role_active_key
  on public.assignments (match_id, staff_id, role_id)
  where status not in ('cancelled', 'reassigned');

-- ===== 0006_posters_newsletters.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0006 Posters, newsletters, link thumbnails (phase 3-5)
--   * poster_types / newsletter_types (catalogs, seeded)
--   * posters, newsletters, newsletter_tasks, newsletter_clips
--   * content_links: platform += instagram/threads, thumb_source, fetch_error
--   * app_settings.newsletter
--   * link_preview_calls (rate limit for the link-preview Edge Function)
--   * storage bucket link-thumbs
-- Idempotent: safe to re-run. Relations between new tables are soft (no FK), see 0001 header;
-- only staff references use FK ... on delete set null.
-- =====================================================================

-- ---------- catalogs ----------
create table if not exists public.poster_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint poster_types_name_key unique (name)
);

create table if not exists public.newsletter_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_types_name_key unique (name)
);

insert into public.poster_types (name, color, sort_order) values
  ('Fact/News', '#2563EB', 0),
  ('Lịch thi đấu', '#16A34A', 1),
  ('Trước trận', '#F59E0B', 2),
  ('Quotes', '#9333EA', 3),
  ('Content', '#6B7280', 4)
on conflict (name) do nothing;

insert into public.newsletter_types (name, color, sort_order) values
  ('Bản tin bóng đá quốc tế', '#2563EB', 0),
  ('Bản tin bóng đá Việt Nam', '#DC2626', 1)
on conflict (name) do nothing;

-- ---------- posters ----------
create table if not exists public.posters (
  id uuid primary key default gen_random_uuid(),
  type_id uuid not null,
  title text not null,
  competition_id uuid,
  match_id uuid,
  designer_id uuid references public.staff (id) on delete set null,
  publish_date date not null,
  note text,
  thumbnail_url text,
  created_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posters_thumbnail_https check (thumbnail_url is null or thumbnail_url ~ '^https://')
);
create index if not exists posters_publish_date_idx on public.posters (publish_date);
create index if not exists posters_designer_idx on public.posters (designer_id);

-- ---------- newsletters ----------
create table if not exists public.newsletters (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  slot_index integer not null check (slot_index >= 0),
  time text not null check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  type_id uuid,
  title text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletters_date_slot_key unique (date, slot_index)
);

create table if not exists public.newsletter_tasks (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null,
  kind text not null check (kind in ('script', 'voice', 'edit_h', 'edit_v')),
  staff_id uuid references public.staff (id) on delete set null,
  done_at timestamptz,
  done_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_tasks_newsletter_kind_key unique (newsletter_id, kind)
);
create index if not exists newsletter_tasks_staff_idx on public.newsletter_tasks (staff_id);

create table if not exists public.newsletter_clips (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null,
  "order" integer not null default 0,
  title text not null,
  assignee_id uuid references public.staff (id) on delete set null,
  status text not null default 'todo' check (status in ('todo', 'done')),
  thumbnail_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_clips_thumbnail_https check (thumbnail_url is null or thumbnail_url ~ '^https://')
);
create index if not exists newsletter_clips_newsletter_idx on public.newsletter_clips (newsletter_id);

-- ---------- updated_at triggers, realtime, grants ----------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['poster_types', 'newsletter_types', 'posters', 'newsletters', 'newsletter_tasks', 'newsletter_clips']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t);
    execute format('alter table public.%I replica identity default', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ---------- soft cascade deletes ----------
create or replace function public.newsletters_cleanup_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.content_links
    where owner_type = 'clip'
      and owner_id in (select id from public.newsletter_clips where newsletter_id = old.id);
  delete from public.content_links where owner_type = 'newsletter' and owner_id = old.id;
  delete from public.newsletter_clips where newsletter_id = old.id;
  delete from public.newsletter_tasks where newsletter_id = old.id;
  return old;
end;
$$;
drop trigger if exists newsletters_cleanup on public.newsletters;
create trigger newsletters_cleanup
  after delete on public.newsletters
  for each row execute function public.newsletters_cleanup_on_delete();

create or replace function public.newsletter_clips_cleanup_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.content_links where owner_type = 'clip' and owner_id = old.id;
  return old;
end;
$$;
drop trigger if exists newsletter_clips_cleanup on public.newsletter_clips;
create trigger newsletter_clips_cleanup
  after delete on public.newsletter_clips
  for each row execute function public.newsletter_clips_cleanup_on_delete();

create or replace function public.posters_cleanup_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.content_links where owner_type = 'poster' and owner_id = old.id;
  return old;
end;
$$;
drop trigger if exists posters_cleanup on public.posters;
create trigger posters_cleanup
  after delete on public.posters
  for each row execute function public.posters_cleanup_on_delete();

-- ---------- RLS ----------
-- catalogs: staff select, manager write
do $$
declare
  t text;
begin
  foreach t in array array['poster_types', 'newsletter_types']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_manager_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())',
      t || '_manager_write', t);
  end loop;
end;
$$;

-- posters / newsletters / newsletter_clips: staff select; non-viewer insert/update
do $$
declare
  t text;
begin
  foreach t in array array['posters', 'newsletters', 'newsletter_clips']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.is_staff() and public.current_staff_role() <> ''viewer'')',
      t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.is_staff() and public.current_staff_role() <> ''viewer'') with check (public.is_staff() and public.current_staff_role() <> ''viewer'')',
      t || '_update', t);
  end loop;
end;
$$;

-- delete: manager or creator (newsletters / clips have no created_by -> manager only)
drop policy if exists posters_delete on public.posters;
create policy posters_delete on public.posters
  for delete to authenticated
  using (public.is_manager() or created_by = public.current_staff_id());

drop policy if exists newsletters_delete on public.newsletters;
create policy newsletters_delete on public.newsletters
  for delete to authenticated using (public.is_manager());

drop policy if exists newsletter_clips_delete on public.newsletter_clips;
create policy newsletter_clips_delete on public.newsletter_clips
  for delete to authenticated using (public.is_manager());

-- newsletter_tasks: staff select; non-viewer insert/update (ensureDay creates rows); delete manager
drop policy if exists newsletter_tasks_select on public.newsletter_tasks;
create policy newsletter_tasks_select on public.newsletter_tasks
  for select to authenticated using (public.is_staff());

drop policy if exists newsletter_tasks_insert on public.newsletter_tasks;
create policy newsletter_tasks_insert on public.newsletter_tasks
  for insert to authenticated
  with check (public.is_staff() and public.current_staff_role() <> 'viewer');

drop policy if exists newsletter_tasks_update on public.newsletter_tasks;
create policy newsletter_tasks_update on public.newsletter_tasks
  for update to authenticated
  using (public.is_staff() and public.current_staff_role() <> 'viewer')
  with check (public.is_staff() and public.current_staff_role() <> 'viewer');

drop policy if exists newsletter_tasks_delete on public.newsletter_tasks;
create policy newsletter_tasks_delete on public.newsletter_tasks
  for delete to authenticated using (public.is_manager());

-- ---------- content_links ----------
alter table public.content_links drop constraint if exists content_links_platform_check;
alter table public.content_links
  add constraint content_links_platform_check
  check (platform in ('facebook', 'youtube', 'tiktok', 'instagram', 'threads', 'other'));

alter table public.content_links
  add column if not exists thumb_source text,
  add column if not exists fetch_error text;

alter table public.content_links drop constraint if exists content_links_thumb_source_check;
alter table public.content_links
  add constraint content_links_thumb_source_check
  check (thumb_source is null or thumb_source in ('auto', 'manual'));

-- ---------- app_settings ----------
alter table public.app_settings add column if not exists newsletter jsonb;

-- ---------- link_preview_calls (rate limit; service role only) ----------
create table if not exists public.link_preview_calls (
  id bigint generated always as identity primary key,
  staff_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists link_preview_calls_staff_at_idx on public.link_preview_calls (staff_id, at desc);
alter table public.link_preview_calls enable row level security;
-- no policies and no grants for anon/authenticated: only the service role (bypasses RLS) can use it
revoke all on public.link_preview_calls from anon, authenticated;

-- ---------- storage bucket link-thumbs ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('link-thumbs', 'link-thumbs', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists link_thumbs_read on storage.objects;
create policy link_thumbs_read on storage.objects for select to public
  using (bucket_id = 'link-thumbs');

-- Edge Function writes with the service role (bypasses RLS). Manual uploads: prefix manual/ only.
drop policy if exists link_thumbs_manual_insert on storage.objects;
create policy link_thumbs_manual_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'link-thumbs'
    and name like 'manual/%'
    and public.is_staff()
    and public.current_staff_role() <> 'viewer'
  );

-- ===== 0007_link_preview_hardening.sql =====
-- TV360 Sports Content Hub — 0007 link-preview hardening
-- Atomic rate limiter for the link-preview Edge Function (replaces the count-then-insert race).

create or replace function public.link_preview_take(p_staff uuid, p_limit int, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int;
begin
  -- serialize concurrent calls for the same staff member until this transaction ends
  perform pg_advisory_xact_lock(hashtext(p_staff::text));

  -- cheap cleanup
  delete from public.link_preview_calls where at < now() - interval '1 day';

  select count(*) into v_count
  from public.link_preview_calls
  where staff_id = p_staff and at >= now() - p_window;

  if v_count >= p_limit then
    return false;
  end if;

  insert into public.link_preview_calls (staff_id) values (p_staff);
  return true;
end;
$$;

revoke all on function public.link_preview_take(uuid, int, interval) from public, anon, authenticated;
grant execute on function public.link_preview_take(uuid, int, interval) to service_role;

-- Rate-limit / cleanup indexes (idempotent).
create index if not exists link_preview_calls_at_idx on public.link_preview_calls (at);
create index if not exists link_preview_calls_staff_at_idx on public.link_preview_calls (staff_id, at desc);

-- ===== 0008_newsletter_integrity.sql =====
-- 0008: newsletter integrity (FKs, atomic ensure-day RPC, server-side tick/publish rules) + link-thumbs listing fix.
-- Idempotent.

-- ---------- orphan cleanup + foreign keys ----------
delete from public.newsletter_tasks t where not exists (select 1 from public.newsletters n where n.id = t.newsletter_id);
delete from public.newsletter_clips c where not exists (select 1 from public.newsletters n where n.id = c.newsletter_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'newsletter_tasks_newsletter_fk') then
    alter table public.newsletter_tasks
      add constraint newsletter_tasks_newsletter_fk foreign key (newsletter_id) references public.newsletters (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'newsletter_clips_newsletter_fk') then
    alter table public.newsletter_clips
      add constraint newsletter_clips_newsletter_fk foreign key (newsletter_id) references public.newsletters (id) on delete cascade;
  end if;
end $$;

-- ---------- atomic ensure-day ----------
create or replace function public.ensure_newsletter_day(p_date date, p_slots text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_idx integer;
  v_kind text;
begin
  if not public.is_staff() or public.current_staff_role() = 'viewer' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_slots is null or coalesce(array_length(p_slots, 1), 0) = 0 or array_length(p_slots, 1) > 12 then
    raise exception 'invalid slots' using errcode = '22023';
  end if;

  for v_idx in 1 .. array_length(p_slots, 1) loop
    insert into public.newsletters (date, slot_index, time, status)
    values (p_date, v_idx - 1, p_slots[v_idx], 'draft')
    on conflict (date, slot_index) do nothing;

    select id into v_id from public.newsletters where date = p_date and slot_index = v_idx - 1;
    foreach v_kind in array array['script', 'voice', 'edit_h', 'edit_v'] loop
      insert into public.newsletter_tasks (newsletter_id, kind)
      values (v_id, v_kind)
      on conflict (newsletter_id, kind) do nothing;
    end loop;
  end loop;
end $$;

revoke all on function public.ensure_newsletter_day(date, text[]) from public, anon;
grant execute on function public.ensure_newsletter_day(date, text[]) to authenticated;

-- ---------- task tick: server decides done_by ----------
create or replace function public.newsletter_tasks_guard_tick()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.done_at is not null and old.done_at is null then
    new.done_by := public.current_staff_id();
  elsif new.done_at is null then
    new.done_by := null;
  else
    new.done_by := old.done_by;
  end if;
  return new;
end $$;

drop trigger if exists newsletter_tasks_guard_tick on public.newsletter_tasks;
create trigger newsletter_tasks_guard_tick
  before update on public.newsletter_tasks
  for each row execute function public.newsletter_tasks_guard_tick();

-- ---------- publish: manager or assigned on one of its tasks ----------
create or replace function public.newsletters_guard_publish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    if not (
      public.is_manager()
      or exists (
        select 1 from public.newsletter_tasks t
        where t.newsletter_id = new.id and t.staff_id is not null and t.staff_id = public.current_staff_id()
      )
    ) then
      raise exception 'only a manager or an assigned staff member can publish' using errcode = '42501';
    end if;
    new.published_at := now();
  end if;
  return new;
end $$;

drop trigger if exists newsletters_guard_publish on public.newsletters;
create trigger newsletters_guard_publish
  before update of status on public.newsletters
  for each row execute function public.newsletters_guard_publish();

-- ---------- link-thumbs: no anonymous bucket listing (public URLs keep working) ----------
drop policy if exists link_thumbs_read on storage.objects;
create policy link_thumbs_read on storage.objects for select to authenticated
  using (bucket_id = 'link-thumbs');

-- 0009: newsletter task assignment permissions. Idempotent.
-- Only managers/admins may set or change newsletter_tasks.staff_id. Changing the assignee resets the tick.
--
-- Trigger order: Postgres fires BEFORE triggers on the same event alphabetically by name.
--   1) newsletter_tasks_assign_guard  (this file; 'a' sorts first)  -> checks permission, resets done_at/done_by on reassign
--   2) newsletter_tasks_guard_tick    (0008)                         -> sees done_at = null, so done_by := null (never set on reassign)
-- A plain tick (done_at only, staff_id unchanged) passes through (1) untouched and is handled by (2).
-- Non-end-user callers (SQL editor / service role: auth.role() <> 'authenticated') are not restricted.

create or replace function public.newsletter_tasks_assign_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' or public.is_manager() then
    if tg_op = 'UPDATE' and new.staff_id is distinct from old.staff_id then
      new.done_at := null;
      new.done_by := null;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.staff_id is not null then
      raise exception 'Chỉ quản lý được đổi người phụ trách bản tin' using errcode = '42501';
    end if;
  elsif new.staff_id is distinct from old.staff_id then
    raise exception 'Chỉ quản lý được đổi người phụ trách bản tin' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists newsletter_tasks_assign_guard on public.newsletter_tasks;
create trigger newsletter_tasks_assign_guard
  before insert or update on public.newsletter_tasks
  for each row execute function public.newsletter_tasks_assign_guard();

-- ---------- manual checks (SQL editor cannot impersonate; run via the app or set role/claims) ----------
-- 1. As producer (non-manager): update newsletter_tasks set staff_id = '<other>' where id = '<t>';
--    -> ERROR 42501 'Chỉ quản lý được đổi người phụ trách bản tin'.
-- 2. As producer: update newsletter_tasks set done_at = now() where id = '<t>';
--    -> succeeds, done_by = producer's staff id.
-- 3. As manager: change staff_id on a ticked task -> done_at and done_by become null.
-- 4. As producer: select public.ensure_newsletter_day(current_date, array['07:00']); -> succeeds (staff_id null on insert).
-- 5. As producer: insert into newsletter_tasks (newsletter_id, kind, staff_id) values (..., '<id>'); -> ERROR 42501.

-- ===== 0010_match_main_support_roles.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0010 Match table roles: "Phụ trách chính" (main) + "Hỗ trợ" (support)
--   * assignment_roles: codes 'main' / 'support' (adopts the legacy un-coded "Trực chính" / "Hỗ trợ" rows)
--   * the 4 highlight roles (hl_cut, km_fbyt, poster, km_tiktok) -> is_active = false (kept, never deleted)
--   * data: per match, ACTIVE highlight-role assignments ordered by created_at, id:
--       1st -> main, 2nd -> support (only into a FREE slot); a staff already holding main/support on the
--       match, a repeated staff, and 3rd+ rows are left untouched (see the report query at the bottom).
-- Idempotent: safe to re-run.
-- =====================================================================

-- 1. roles (adopt legacy rows first so we do not end up with two "Hỗ trợ")
update public.assignment_roles
   set code = 'main', name = 'Phụ trách chính', is_active = true
 where code is null and lower(trim(name)) in ('trực chính', 'phụ trách chính')
   and not exists (select 1 from public.assignment_roles where code = 'main')
   and id = (select id from public.assignment_roles where code is null and lower(trim(name)) in ('trực chính', 'phụ trách chính') order by sort_order, created_at limit 1);

update public.assignment_roles
   set code = 'support', is_active = true
 where code is null and lower(trim(name)) = 'hỗ trợ'
   and not exists (select 1 from public.assignment_roles where code = 'support')
   and id = (select id from public.assignment_roles where code is null and lower(trim(name)) = 'hỗ trợ' order by sort_order, created_at limit 1);

insert into public.assignment_roles (name, code, sort_order)
select v.name, v.code, v.ord + coalesce((select max(sort_order) + 1 from public.assignment_roles), 0)
from (values
  ('Phụ trách chính', 'main', 0),
  ('Hỗ trợ', 'support', 1)
) as v (name, code, ord)
on conflict (code) do nothing;

update public.assignment_roles set is_active = false
 where code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok') and is_active;

-- 2. data migration
with roles as (
  select
    (select id from public.assignment_roles where code = 'main') as main_id,
    (select id from public.assignment_roles where code = 'support') as support_id
),
hl as (
  select a.id, a.match_id, a.staff_id, a.created_at,
         row_number() over (partition by a.match_id, a.staff_id order by a.created_at, a.id) as staff_rn
  from public.assignments a
  join public.assignment_roles r on r.id = a.role_id
  where r.code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok')
    and a.status not in ('cancelled', 'reassigned')
),
cand as (
  -- first row per staff, and staff not already holding main/support on that match
  select h.*, row_number() over (partition by h.match_id order by h.created_at, h.id) as rn
  from hl h, roles
  where h.staff_rn = 1
    and not exists (
      select 1 from public.assignments x
      where x.match_id = h.match_id and x.staff_id = h.staff_id
        and x.role_id in (roles.main_id, roles.support_id)
        and x.status not in ('cancelled', 'reassigned')
    )
),
slots as (
  select m.match_id,
         array_remove(array[
           case when not exists (select 1 from public.assignments x where x.match_id = m.match_id and x.role_id = roles.main_id and x.status not in ('cancelled', 'reassigned')) then roles.main_id end,
           case when not exists (select 1 from public.assignments x where x.match_id = m.match_id and x.role_id = roles.support_id and x.status not in ('cancelled', 'reassigned')) then roles.support_id end
         ], null) as free
  from (select distinct match_id from cand) m, roles
),
plan as (
  select c.id, s.free[c.rn] as new_role_id
  from cand c join slots s on s.match_id = c.match_id
  where c.rn <= coalesce(array_length(s.free, 1), 0)
)
update public.assignments a
   set role_id = p.new_role_id, updated_at = now()
  from plan p
 where a.id = p.id and p.new_role_id is not null;

-- 3. Report (run manually): matches that still have active highlight-role assignments left over
--    (3rd+ person, duplicates or staff already main/support) -> re-pick them by hand.
-- select m.id, m.title, m.start_at, count(*) as leftover, string_agg(s.display_name || ' (' || r.code || ')', ', ') as who
--   from public.assignments a
--   join public.assignment_roles r on r.id = a.role_id and r.code in ('hl_cut', 'km_fbyt', 'poster', 'km_tiktok')
--   join public.matches m on m.id = a.match_id
--   join public.staff s on s.id = a.staff_id
--  where a.status not in ('cancelled', 'reassigned')
--  group by m.id, m.title, m.start_at
--  order by m.start_at;


-- ===== 0011_newsletter_types_rename.sql =====
-- 0011: rename the two built-in newsletter types in place (ids kept, nothing deleted/deactivated).
--   'Bản tin bóng đá quốc tế'  -> 'Bản tin Sáng'
--   'Bản tin bóng đá Việt Nam' -> 'Bản tin Chiều'
-- Idempotent. Match is case-insensitive, trimmed, whitespace-collapsed, accented or unaccented.
-- If the target name already exists (unique constraint), the rename is skipped with a NOTICE.

do $$
declare
  pair  text[];
  pairs text[][] := array[
    array['bản tin bóng đá quốc tế',  'Bản tin Sáng',  'ban tin bong da quoc te'],
    array['bản tin bóng đá việt nam', 'Bản tin Chiều', 'ban tin bong da viet nam']
  ];
  r record;
begin
  foreach pair slice 1 in array pairs loop
    for r in
      select id, name from public.newsletter_types
       where lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) in (pair[1], pair[3])
         and name <> pair[2]
    loop
      if exists (select 1 from public.newsletter_types where name = pair[2] and id <> r.id) then
        raise notice 'newsletter_types: "%" already exists, skip renaming "%" (id %)', pair[2], r.name, r.id;
      else
        update public.newsletter_types set name = pair[2], updated_at = now() where id = r.id;
      end if;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Review: list all newsletter types with usage, then decide which others to keep.
-- select t.id, t.name, t.active, t.sort_order, count(n.id) as usage_count
--   from public.newsletter_types t
--   left join public.newsletters n on n.type_id = t.id
--  group by t.id, t.name, t.active, t.sort_order
--  order by t.sort_order, t.name;
--
-- Example: deactivate a type you no longer want (keeps history):
-- update public.newsletter_types set active = false, updated_at = now() where name = '<tên loại cần ẩn>';

-- ===== 0012_phase6_ads_products_retention.sql =====
-- =====================================================================
-- TV360 Sports Content Hub — 0012 Phase 6: ads / exclusive, products, retention
--   A. matches.is_exclusive, ad_brands, match_ad_brands, newsletter_ad_brands (+ seed 4 brands)
--   C. product_categories, slot_category_map (+ seed), content_links: seq / duration_sec / published_at /
--      category_id / owner_staff_id / auto_fields; unique key now includes seq; owner default + guard triggers
--   D. app_settings.retention_months, retention_cutoff(), purge_old_data(), purge_old_data_scheduled(),
--      purge_storage_candidates(), retention_reminder(), call_purge_storage(), pg_cron jobs
--   Auth. auto-create staff for first Google login (trigger on_auth_user_created_zz_auto_staff)
-- Idempotent: safe to re-run. Needs (for the cron part only): pg_cron + pg_net enabled in
-- Dashboard -> Database -> Extensions BEFORE running; if missing the cron part is skipped with a NOTICE.
-- Timezone rule: all "month" logic is Vietnam time (Asia/Ho_Chi_Minh, UTC+7).
-- =====================================================================

-- =====================================================================
-- A. Exclusive + advertising brands
-- =====================================================================
alter table public.matches add column if not exists is_exclusive boolean not null default false;

create table if not exists public.ad_brands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tvc_url text,
  note text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_brands_name_key unique (name),
  constraint ad_brands_tvc_url_https check (tvc_url is null or tvc_url ~ '^https://')
);

create table if not exists public.match_ad_brands (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  brand_id uuid not null references public.ad_brands (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint match_ad_brands_pair_key unique (match_id, brand_id)
);
create index if not exists match_ad_brands_brand_idx on public.match_ad_brands (brand_id);

create table if not exists public.newsletter_ad_brands (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null references public.newsletters (id) on delete cascade,
  brand_id uuid not null references public.ad_brands (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint newsletter_ad_brands_pair_key unique (newsletter_id, brand_id)
);
create index if not exists newsletter_ad_brands_brand_idx on public.newsletter_ad_brands (brand_id);

insert into public.ad_brands (name, sort_order) values
  ('Hoàng Hà Mobile', 0),
  ('Pencco', 1),
  ('US Kolor', 2),
  ('Kobler', 3)
on conflict (name) do nothing;

-- =====================================================================
-- C. Products: categories, slot -> category map, content_links extensions
-- =====================================================================
create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_video boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_categories_name_key unique (name)
);

insert into public.product_categories (name, is_video, sort_order) values
  ('Thiết kế Poster thể thao', false, 0),
  ('Highlight/Best Cut', true, 1),
  ('Clip ngắn', true, 2),
  ('Bản tin', true, 3)
on conflict (name) do nothing;

create table if not exists public.slot_category_map (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('match', 'poster', 'newsletter', 'clip')),
  slot_prefix text not null default '',
  category_id uuid not null references public.product_categories (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint slot_category_map_owner_prefix_key unique (owner_type, slot_prefix)
);

insert into public.slot_category_map (owner_type, slot_prefix, category_id)
select v.owner_type, v.slot_prefix, c.id
from (values
  ('match', 'poster_result', 'Thiết kế Poster thể thao'),
  ('match', 'hl_', 'Highlight/Best Cut'),
  ('match', 'km_', 'Clip ngắn'),
  ('poster', '', 'Thiết kế Poster thể thao'),
  ('clip', '', 'Clip ngắn'),
  ('newsletter', '', 'Bản tin')
) as v (owner_type, slot_prefix, category_name)
join public.product_categories c on c.name = v.category_name
on conflict (owner_type, slot_prefix) do nothing;

-- ---------- content_links ----------
alter table public.content_links
  add column if not exists seq integer not null default 1,
  add column if not exists duration_sec integer,
  add column if not exists published_at date,
  add column if not exists category_id uuid references public.product_categories (id) on delete set null,
  add column if not exists owner_staff_id uuid references public.staff (id) on delete set null,
  add column if not exists auto_fields text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'content_links_seq_check') then
    alter table public.content_links add constraint content_links_seq_check check (seq >= 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'content_links_duration_sec_check') then
    alter table public.content_links add constraint content_links_duration_sec_check check (duration_sec is null or duration_sec >= 0);
  end if;
  -- 0005 named the unique key content_links_owner_slot_key (owner_type, owner_id, slot) -> now includes seq
  alter table public.content_links drop constraint if exists content_links_owner_slot_key;
  if not exists (select 1 from pg_constraint where conname = 'content_links_owner_slot_seq_key') then
    alter table public.content_links
      add constraint content_links_owner_slot_seq_key unique (owner_type, owner_id, slot, seq);
  end if;
end;
$$;

create index if not exists content_links_published_at_idx on public.content_links (published_at);
create index if not exists content_links_owner_staff_idx on public.content_links (owner_staff_id);

-- owner default (from created_by) + guard (non-manager may only set themselves).
-- auth.uid() is null (SQL editor / service role / cron) is never restricted.
create or replace function public.content_links_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if new.owner_staff_id is not null
       and new.owner_staff_id is distinct from public.current_staff_id()
       and (tg_op = 'INSERT' or new.owner_staff_id is distinct from old.owner_staff_id) then
      raise exception 'Chỉ quản lý được đổi người làm của sản phẩm' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' and new.owner_staff_id is null then
    new.owner_staff_id := new.created_by;
  end if;
  return new;
end;
$$;

drop trigger if exists content_links_owner_guard on public.content_links;
create trigger content_links_owner_guard
  before insert or update on public.content_links
  for each row execute function public.content_links_owner_guard();

-- =====================================================================
-- Common for the 5 new tables: updated_at trigger, RLS, grants, realtime
-- =====================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['ad_brands', 'match_ad_brands', 'newsletter_ad_brands', 'product_categories', 'slot_category_map']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t);
    execute format('alter table public.%I replica identity default', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff())', t || '_select', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;

  -- write: manager for ad brands + join tables, admin for category catalogs
  foreach t in array array['ad_brands', 'match_ad_brands', 'newsletter_ad_brands']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_manager_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_manager()) with check (public.is_manager())',
      t || '_manager_write', t);
  end loop;
  foreach t in array array['product_categories', 'slot_category_map']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',
      t || '_admin_write', t);
  end loop;
end;
$$;

-- =====================================================================
-- D. Retention
-- =====================================================================
alter table public.app_settings add column if not exists retention_months integer not null default 3;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'app_settings_retention_months_check') then
    alter table public.app_settings
      add constraint app_settings_retention_months_check check (retention_months between 1 and 24);
  end if;
end;
$$;

-- only admins may change retention_months (service role / SQL editor have auth.uid() null and pass)
create or replace function public.guard_retention_months()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.retention_months is distinct from old.retention_months
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Chỉ admin được đổi số tháng lưu trữ' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists app_settings_guard_retention on public.app_settings;
create trigger app_settings_guard_retention
  before update on public.app_settings
  for each row execute function public.guard_retention_months();

-- backfill published_at (VN date of creation) for existing links without one; idempotent (only nulls)
update public.content_links
   set published_at = (created_at at time zone 'Asia/Ho_Chi_Minh')::date
 where published_at is null and url <> '';

-- first day (VN) of the oldest month that is kept: current VN month - (retention_months - 1)
create or replace function public.retention_cutoff(p_now timestamptz default now())
returns date
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_months integer;
begin
  select retention_months into v_months from public.app_settings where id = 'app';
  v_months := coalesce(v_months, 3);
  return (date_trunc('month', p_now at time zone 'Asia/Ho_Chi_Minh') - make_interval(months => v_months - 1))::date;
end;
$$;

revoke all on function public.retention_cutoff(timestamptz) from public, anon;
grant execute on function public.retention_cutoff(timestamptz) to authenticated, service_role;

-- HARD delete of everything older than p_cutoff (VN date). Returns row counts per table.
-- Never touches: staff, catalogs, competitions/seasons/stages/participants, app_settings,
-- ad_brands, product_categories, slot_category_map.
create or replace function public.purge_old_data(p_cutoff date default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cutoff date := coalesce(p_cutoff, public.retention_cutoff());
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_ts timestamptz;
  v_links_before bigint;
  v_links_after bigint;
  v_assignments bigint;
  v_tasks bigint;
  n_logs bigint := 0;
  n_deliveries bigint := 0;
  n_notifications bigint := 0;
  n_matches bigint := 0;
  n_newsletters bigint := 0;
  n_posters bigint := 0;
  n_links_direct bigint := 0;
  n_publishing bigint := 0;
  n_swaps bigint := 0;
  n_busy bigint := 0;
  n_avail bigint := 0;
  n_pubs bigint := 0;
  n_batches bigint := 0;
  n_calls bigint := 0;
  v_result jsonb;
begin
  if v_cutoff > v_month_start then
    raise exception 'purge_old_data: cutoff % is after the first day of the current VN month (%)', v_cutoff, v_month_start
      using errcode = '22023';
  end if;

  -- serialize concurrent runs (cron + manual)
  perform pg_advisory_xact_lock(hashtext('purge_old_data'));

  v_ts := v_cutoff::timestamp at time zone 'Asia/Ho_Chi_Minh';
  select count(*) into v_links_before from public.content_links;

  -- 1. logs / notifications (deliveries first: they reference notifications)
  delete from public.activity_logs where created_at < v_ts;
  get diagnostics n_logs = row_count;
  delete from public.notification_deliveries where created_at < v_ts;
  get diagnostics n_deliveries = row_count;
  delete from public.notifications where created_at < v_ts;
  get diagnostics n_notifications = row_count;

  -- 2. matches -> AFTER DELETE triggers remove assignments (+ swap requests), tasks, content_links;
  --    match_ad_brands goes by FK cascade; publishing_records.match_id is nulled
  select count(*) into v_assignments from public.assignments
    where match_id in (select id from public.matches where start_at < v_ts);
  select count(*) into v_tasks from public.tasks
    where match_id in (select id from public.matches where start_at < v_ts);
  delete from public.matches where start_at < v_ts;
  get diagnostics n_matches = row_count;

  -- 3. newsletters -> trigger removes clips, tasks, links; newsletter_ad_brands by FK cascade
  delete from public.newsletters where date < v_cutoff;
  get diagnostics n_newsletters = row_count;

  -- 4. posters -> trigger removes their links
  delete from public.posters where publish_date < v_cutoff;
  get diagnostics n_posters = row_count;

  -- 5. remaining links (published_at, else created_at as VN date)
  delete from public.content_links
   where coalesce(published_at, (created_at at time zone 'Asia/Ho_Chi_Minh')::date) < v_cutoff;
  get diagnostics n_links_direct = row_count;
  select count(*) into v_links_after from public.content_links;

  -- 6. leftovers without a parent cascade
  delete from public.publishing_records
   where coalesce(published_at, scheduled_at, created_at) < v_ts;
  get diagnostics n_publishing = row_count;
  delete from public.shift_swap_requests where created_at < v_ts;
  get diagnostics n_swaps = row_count;
  delete from public.busy_slots where end_at < v_ts;
  get diagnostics n_busy = row_count;
  delete from public.availability_confirmations where week_start < v_cutoff;
  get diagnostics n_avail = row_count;
  delete from public.schedule_publications where week_start < v_cutoff;
  get diagnostics n_pubs = row_count;
  delete from public.import_batches where created_at < v_ts;
  get diagnostics n_batches = row_count;
  delete from public.link_preview_calls where at < v_ts;
  get diagnostics n_calls = row_count;

  v_result := jsonb_build_object(
    'cutoff', v_cutoff,
    'matches', n_matches,
    'assignments', v_assignments,
    'tasks', v_tasks,
    'newsletters', n_newsletters,
    'posters', n_posters,
    'content_links', v_links_before - v_links_after,
    'content_links_direct', n_links_direct,
    'activity_logs', n_logs,
    'notification_deliveries', n_deliveries,
    'notifications', n_notifications,
    'publishing_records', n_publishing,
    'shift_swap_requests', n_swaps,
    'busy_slots', n_busy,
    'availability_confirmations', n_avail,
    'schedule_publications', n_pubs,
    'import_batches', n_batches,
    'link_preview_calls', n_calls
  );

  -- audit line (skipped when nothing was deleted, so dry checks leave no trace)
  if n_matches + v_assignments + v_tasks + n_newsletters + n_posters + (v_links_before - v_links_after)
     + n_logs + n_deliveries + n_notifications + n_publishing + n_swaps + n_busy + n_avail + n_pubs
     + n_batches + n_calls > 0 then
    insert into public.activity_logs (actor_id, entity, entity_id, action, after, note)
    values (
      null, 'system', 'purge', 'purge', v_result,
      format('Tự động xoá dữ liệu trước %s: %s trận, %s link, %s bản tin, %s poster',
             to_char(v_cutoff, 'DD/MM/YYYY'), n_matches, v_links_before - v_links_after, n_newsletters, n_posters)
    );
  end if;

  return v_result;
end;
$$;

-- cron entry point: pg_cron has no "first day" syntax -> runs daily, acts only on VN day 1
create or replace function public.purge_old_data_scheduled()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if extract(day from (now() at time zone 'Asia/Ho_Chi_Minh')) <> 1 then
    return null;
  end if;
  return public.purge_old_data(null);
end;
$$;

-- link-thumbs files (older than 24h) that no row references any more. Hard-locked to this bucket.
create or replace function public.purge_storage_candidates(p_bucket text, p_limit integer default 100)
returns setof text
language plpgsql
stable
security definer
set search_path = public, storage, pg_temp
as $$
begin
  if p_bucket is distinct from 'link-thumbs' then
    raise exception 'purge_storage_candidates: bucket % is not allowed', p_bucket using errcode = '42501';
  end if;
  return query
    with refs as (
      select thumbnail_url as u from public.content_links where thumbnail_url is not null
      union all
      select thumbnail_url from public.posters where thumbnail_url is not null
      union all
      select thumbnail_url from public.newsletter_clips where thumbnail_url is not null
    )
    , ref_names as (
      select distinct substring(u from '/link-thumbs/([^?#]+)') as n from refs
    )
    select o.name
      from storage.objects o
     where o.bucket_id = 'link-thumbs'
       and o.created_at < now() - interval '24 hours'
       and not exists (select 1 from ref_names rn where rn.n = o.name)
     order by o.created_at
     limit greatest(1, least(coalesce(p_limit, 100), 1000));
end;
$$;

-- day 25 (VN): in-app reminder for every active admin/manager, once per month per person
create or replace function public.retention_reminder()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_months integer;
  v_vn timestamp := now() at time zone 'Asia/Ho_Chi_Minh';
  v_next date := (date_trunc('month', v_vn) + interval '1 month')::date; -- day of the next purge
  v_cut date;
  v_body text;
  v_key text;
  v_notif uuid;
  v_count integer := 0;
  r record;
begin
  select retention_months into v_months from public.app_settings where id = 'app';
  v_months := coalesce(v_months, 3);
  v_cut := (v_next - make_interval(months => v_months - 1))::date; -- cutoff of that purge
  v_body := format(
    'Ngày 1/%s sẽ xoá dữ liệu tháng %s. Hãy xuất file đối soát / sao lưu nếu cần.',
    to_char(v_next, 'FMMM/YYYY'),
    to_char(v_cut - interval '1 month', 'FMMM/YYYY'));

  for r in
    select id from public.staff where status = 'active' and system_role in ('admin', 'manager')
  loop
    -- dedupe_key is unique per (key, channel) -> include the staff id
    v_key := 'retention:' || to_char(v_vn, 'YYYY-MM') || ':' || r.id::text;
    insert into public.notification_deliveries (staff_id, dedupe_key, channel, status, sent_at)
    values (r.id, v_key, 'in_app', 'sent', now())
    on conflict (dedupe_key, channel) do nothing;
    if found then
      insert into public.notifications (recipient_id, type, title, body, link)
      values (r.id, 'retention', 'Sắp xoá dữ liệu cũ', v_body, '/settings')
      returning id into v_notif;
      update public.notification_deliveries set notification_id = v_notif
       where dedupe_key = v_key and channel = 'in_app';
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- POST to the purge-storage Edge Function using Vault secrets. No-op when vault / pg_net / secrets are missing.
-- p_force = true skips the "VN day 1" guard (manual test).
create or replace function public.call_purge_storage(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_key text;
  v_secret text;
begin
  if not p_force and extract(day from (now() at time zone 'Asia/Ho_Chi_Minh')) <> 1 then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_key using 'reminders_key';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return;
  end if;

  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using v_url,
          jsonb_strip_nulls(jsonb_build_object(
            'Content-Type', 'application/json',
            'x-purge-secret', v_secret,
            'apikey', nullif(v_key, ''),
            'Authorization', case when coalesce(v_key, '') <> '' then 'Bearer ' || v_key end
          )),
          '{}'::jsonb;
exception when others then
  raise warning 'call_purge_storage failed: %', sqlerrm;
end;
$$;

-- D functions: server-side only
revoke all on function public.purge_old_data(date) from public, anon, authenticated;
revoke all on function public.purge_old_data_scheduled() from public, anon, authenticated;
revoke all on function public.purge_storage_candidates(text, integer) from public, anon, authenticated;
revoke all on function public.retention_reminder() from public, anon, authenticated;
revoke all on function public.call_purge_storage(boolean) from public, anon, authenticated;
grant execute on function public.purge_old_data(date) to service_role;
grant execute on function public.purge_old_data_scheduled() to service_role;
grant execute on function public.purge_storage_candidates(text, integer) to service_role;
grant execute on function public.retention_reminder() to service_role;
grant execute on function public.call_purge_storage(boolean) to service_role;

-- ---------- cron jobs (UTC; VN = UTC+7) ----------
do $$
declare
  j record;
  has_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
  has_net boolean := exists (select 1 from pg_extension where extname = 'pg_net');
begin
  if not has_cron then
    raise notice '0012: pg_cron is not enabled -> cron jobs skipped. Enable it in Dashboard -> Database -> Extensions and re-run this migration.';
    return;
  end if;
  if not has_net then
    raise notice '0012: pg_net is not enabled -> job purge-storage skipped (enable pg_net and re-run).';
  end if;

  for j in
    select * from (values
      ('purge-old-data',     '30 17 * * *', 'select public.purge_old_data_scheduled();', true),
      ('purge-storage',      '45 17 * * *', 'select public.call_purge_storage();',       has_net),
      ('retention-reminder', '0 2 25 * *',  'select public.retention_reminder();',       true)
    ) as v (jobname, schedule, command, enabled)
  loop
    if exists (select 1 from cron.job where jobname = j.jobname) then
      perform cron.unschedule(j.jobname);
    end if;
    if j.enabled then
      perform cron.schedule(j.jobname, j.schedule, j.command);
    end if;
  end loop;
end;
$$;

-- =====================================================================
-- Auth: first Google login -> create a staff row (viewer / active). Rebuilt to match the hand-made DB object.
-- Compatible with on_auth_user_created_link_staff (0002): that trigger links an EXISTING staff by email first
-- ('link' sorts before 'zz'); this one skips when a staff with that email already exists.
-- =====================================================================
create or replace function public.auto_create_staff_for_google_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_meta jsonb;
  v_name text;
  v_display text;
  v_n integer := 1;
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', '') <> 'google'
     or new.email is null or btrim(new.email) = '' then
    return new;
  end if;
  if exists (select 1 from public.staff where auth_user_id = new.id or lower(email) = lower(new.email)) then
    return new;
  end if;

  v_meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name := coalesce(
    nullif(btrim(v_meta ->> 'full_name'), ''),
    nullif(btrim(v_meta ->> 'name'), ''),
    split_part(new.email, '@', 1)
  );
  v_display := v_name;
  while exists (select 1 from public.staff where display_name = v_display) loop
    v_n := v_n + 1;
    v_display := v_name || ' ' || v_n;
  end loop;

  insert into public.staff (auth_user_id, full_name, display_name, email, avatar_url, system_role, status)
  values (
    new.id, v_name, v_display, new.email,
    coalesce(nullif(v_meta ->> 'avatar_url', ''), nullif(v_meta ->> 'picture', '')),
    'viewer', 'active'
  );
  return new;
exception when others then
  raise warning 'auto_create_staff_for_google_user failed for %: %', new.email, sqlerrm;
  return new;
end;
$$;

revoke all on function public.auto_create_staff_for_google_user() from public, anon, authenticated;

-- Drop any OTHER trigger on auth.users that runs the same function (e.g. a hand-made one with another name).
do $$
declare
  t record;
begin
  for t in
    select tg.tgname
      from pg_trigger tg
      join pg_proc p on p.oid = tg.tgfoid
      join pg_namespace n on n.oid = p.pronamespace
     where tg.tgrelid = 'auth.users'::regclass
       and not tg.tgisinternal
       and n.nspname = 'public'
       and p.proname = 'auto_create_staff_for_google_user'
       and tg.tgname <> 'on_auth_user_created_zz_auto_staff'
  loop
    execute format('drop trigger if exists %I on auth.users', t.tgname);
  end loop;
end;
$$;

drop trigger if exists on_auth_user_created_zz_auto_staff on auth.users;
create trigger on_auth_user_created_zz_auto_staff
  after insert on auth.users
  for each row execute function public.auto_create_staff_for_google_user();

-- =====================================================================
-- Manual checklist (the SQL editor cannot be run from the repo; do these by hand)
--
-- BEFORE running 0012
--  1. Dashboard -> Database -> Extensions: enable pg_cron and pg_net (otherwise the cron part is skipped, not failed).
--  2. Diff the existing hand-made auto-staff function against this file, keep the better one:
--       select pg_get_functiondef('public.auto_create_staff_for_google_user'::regproc);
--     and the triggers on auth.users:
--       select tgname, tgenabled from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;
--     (0012 drops any other trigger running auto_create_staff_for_google_user; after the run only
--      on_auth_user_created_link_staff and on_auth_user_created_zz_auto_staff should remain.)
--
-- AFTER running 0012
--  3. Vault secrets (SQL editor; skip any that already exist, e.g. reminders_key from the reminders setup):
--       select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/purge-storage', 'purge_storage_url');
--       select vault.create_secret('<same value as the PURGE_SECRET Edge Function secret>', 'purge_secret');
--       select vault.create_secret('<anon key>', 'reminders_key');
--     (check: select name from vault.decrypted_secrets;)
--  4. Deploy Edge Function + secret:
--       npx supabase functions deploy purge-storage
--       npx supabase secrets set PURGE_SECRET=<hex>
--  5. Cron jobs present:
--       select jobname, schedule, active from cron.job order by jobname;
--     expected: purge-old-data (30 17 * * *), purge-storage (45 17 * * *), retention-reminder (0 2 25 * *).
--  6. Dry check of the purge (cutoff far in the past -> all counts 0, writes no log):
--       select public.purge_old_data('2000-01-01');
--     Guard check (must raise): select public.purge_old_data('2999-01-01');
--     Current cutoff: select public.retention_cutoff();   -- in Dec 2026 -> 2026-10-01 with retention_months = 3
--  7. Storage purge: candidates directly: select * from public.purge_storage_candidates('link-thumbs', 20);
--     Edge Function dry run: POST .../purge-storage?dryRun=1 with header x-purge-secret.
--     Manual trigger of the DB side (ignores the day-1 guard): select public.call_purge_storage(true);
--  8. Reminder test (creates real notifications for admins/managers, once per month): select public.retention_reminder();
--  9. Seed sanity: select name from public.ad_brands; select name from public.product_categories;
--       select owner_type, slot_prefix from public.slot_category_map;
-- 10. Constraint swap: select conname from pg_constraint where conrelid = 'public.content_links'::regclass and contype = 'u';
--     expected: content_links_owner_slot_seq_key only (content_links_owner_slot_key is gone).
-- 11. Backfill: content_links.published_at was set (VN date of created_at) for existing links that had none:
--       select count(*) from public.content_links where published_at is null and url <> '';   -- expected 0
-- =====================================================================

-- ===== 0013_purge_storage_auth.sql =====
-- 0013: purge-storage auth fix (idempotent). Re-run safe.
-- Cause: 401 from the Edge Function despite equal secrets -> stray whitespace/newline in vault values or header handling.
-- Fix: trim vault values, send secret in BOTH header x-purge-secret and JSON body {"secret": ...}; drop apikey/Authorization
-- (Edge Function is deployed with Verify JWT OFF, so reminders_key is no longer needed). Only call_purge_storage used reminders_key.

create or replace function public.call_purge_storage(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  if not p_force and extract(day from (now() at time zone 'Asia/Ho_Chi_Minh')) <> 1 then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return;
  end if;

  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using v_url,
          jsonb_build_object('content-type', 'application/json', 'x-purge-secret', v_secret),
          jsonb_build_object('secret', v_secret);
exception when others then
  raise warning 'call_purge_storage failed: %', sqlerrm;
end;
$$;

-- Diagnostics: returns the pg_net request id; Edge Function replies with lengths + match flag only (no values).
create or replace function public.call_purge_storage_diag()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_id bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;

  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;

  v_url := v_url || case when position('?' in v_url) > 0 then '&diag=1' else '?diag=1' end;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    into v_id
    using v_url,
          jsonb_build_object('content-type', 'application/json', 'x-purge-secret', v_secret),
          jsonb_build_object('secret', v_secret);
  return v_id;
exception when others then
  raise warning 'call_purge_storage_diag failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.call_purge_storage(boolean) from public, anon, authenticated;
revoke all on function public.call_purge_storage_diag() from public, anon, authenticated;
grant execute on function public.call_purge_storage(boolean) to service_role;
grant execute on function public.call_purge_storage_diag() to service_role;

-- ---------- Checklist (run manually in SQL editor) ----------
--  a) Re-run this file (0013).
--  b) Detect stray whitespace (compare with expected lengths: purge_secret 40):
--       select name, length(decrypted_secret) from vault.decrypted_secrets
--         where name in ('purge_secret','reminders_key','purge_storage_url');
--     Fix: select vault.update_secret(id, btrim(decrypted_secret, E' \t\r\n')) from vault.decrypted_secrets where name = '<name>';
--  c) Diag: select public.call_purge_storage_diag();   -- returns <id>
--       select status_code, content from net._http_response where id = <id>;   -- expect match:true
--  d) Real call: select public.call_purge_storage(true);  then check net._http_response / function logs.

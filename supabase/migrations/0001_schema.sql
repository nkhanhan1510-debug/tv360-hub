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

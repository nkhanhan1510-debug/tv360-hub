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

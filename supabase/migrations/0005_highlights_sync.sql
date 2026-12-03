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

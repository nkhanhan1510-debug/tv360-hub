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

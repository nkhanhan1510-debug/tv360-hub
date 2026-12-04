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

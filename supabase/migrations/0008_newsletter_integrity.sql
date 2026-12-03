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

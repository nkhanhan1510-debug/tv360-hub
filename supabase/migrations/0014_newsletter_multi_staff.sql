-- 0014: up to 3 people per newsletter role (seq 0 = primary, 1..2 = extra people)
--       + service_role table grants (new Supabase projects no longer grant them automatically;
--         Edge Functions such as link-preview need them). Idempotent.

-- ---------- service_role grants ----------
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- ---------- newsletter_tasks.seq ----------
alter table public.newsletter_tasks add column if not exists seq smallint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'newsletter_tasks_seq_range') then
    alter table public.newsletter_tasks add constraint newsletter_tasks_seq_range check (seq between 0 and 2);
  end if;
  if exists (select 1 from pg_constraint where conname = 'newsletter_tasks_newsletter_kind_key') then
    alter table public.newsletter_tasks drop constraint newsletter_tasks_newsletter_kind_key;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'newsletter_tasks_newsletter_kind_seq_key') then
    alter table public.newsletter_tasks
      add constraint newsletter_tasks_newsletter_kind_seq_key unique (newsletter_id, kind, seq);
  end if;
end $$;

-- ensure_newsletter_day only creates the primary row (seq 0) of each role.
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
      insert into public.newsletter_tasks (newsletter_id, kind, seq)
      values (v_id, v_kind, 0)
      on conflict (newsletter_id, kind, seq) do nothing;
    end loop;
  end loop;
end $$;

revoke all on function public.ensure_newsletter_day(date, text[]) from public, anon;
grant execute on function public.ensure_newsletter_day(date, text[]) to authenticated;

-- Extra people (seq 1..2) are inserted/deleted by managers from the client: the existing
-- newsletter_tasks insert/delete policies and newsletter_tasks_assign_guard (0009) already
-- restrict staff_id changes to managers/admins.

-- Verify:
-- select conname from pg_constraint where conrelid = 'public.newsletter_tasks'::regclass;
-- select kind, seq, count(*) from public.newsletter_tasks group by 1, 2 order by 1, 2;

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

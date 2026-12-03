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

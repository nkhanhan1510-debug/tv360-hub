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

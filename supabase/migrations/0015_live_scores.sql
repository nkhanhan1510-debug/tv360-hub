-- 0015: live scores from API-Football (idempotent, re-run safe).
--
--   * public.match_live_scores  one row per match, written by the Edge Function `live-scores`
--                               (service role). Staff read it; managers may link a fixture by hand.
--   * public.live_score_meta    one row of bookkeeping for the function (API calls per day, last call).
--                               No policies: only the service role reads/writes it.
--   * public.call_live_scores() called every minute by pg_cron. It only calls the Edge Function while a
--                               football match is in play (kick-off up to 130 min, longer while extra time is
--                               shown live, not final yet), so no
--                               API quota is spent on quiet hours. The function then paces itself so the
--                               100 free requests a day last until the day's last match ends. Reuses the Vault secrets of 0012 (purge_storage_url,
--                               purge_secret, reminders_key): the URL of `live-scores` is derived from
--                               purge_storage_url, and the function accepts PURGE_SECRET as its cron secret.
--
-- Before running: pg_cron + pg_net enabled (same as 0012). After running: deploy the function
--   npx supabase functions deploy live-scores --no-verify-jwt
-- and add the secret API_FOOTBALL_KEY (Dashboard -> Edge Functions -> Secrets).

-- ---------- tables ----------
create table if not exists public.match_live_scores (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  api_fixture_id bigint,
  link_mode text not null default 'auto',
  status_short text,
  elapsed integer,
  extra_time integer,
  home_goals integer,
  away_goals integer,
  home_pen integer,
  away_pen integer,
  home_name text,
  away_name text,
  polled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint match_live_scores_match_key unique (match_id),
  constraint match_live_scores_link_mode_check check (link_mode in ('auto', 'manual'))
);
create index if not exists match_live_scores_fixture_idx on public.match_live_scores (api_fixture_id);

create table if not exists public.live_score_meta (
  id integer primary key default 1,
  day date,
  calls_today integer not null default 0,
  last_call_at timestamptz,
  last_error text,
  api_remaining integer,
  updated_at timestamptz not null default now(),
  constraint live_score_meta_singleton check (id = 1)
);
alter table public.live_score_meta add column if not exists api_remaining integer;
insert into public.live_score_meta (id) values (1) on conflict (id) do nothing;
alter table public.live_score_meta enable row level security;
revoke all on public.live_score_meta from anon, authenticated;

-- ---------- service_role grants (as in 0014) ----------
grant all on public.match_live_scores to service_role;
grant all on public.live_score_meta to service_role;

-- ---------- updated_at trigger, RLS, realtime ----------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  drop trigger if exists match_live_scores_set_updated_at on public.match_live_scores;
  create trigger match_live_scores_set_updated_at before update on public.match_live_scores
    for each row execute function public.set_updated_at();

  alter table public.match_live_scores replica identity default;
  alter table public.match_live_scores enable row level security;
  grant select, insert, update, delete on public.match_live_scores to authenticated;

  drop policy if exists match_live_scores_select on public.match_live_scores;
  create policy match_live_scores_select on public.match_live_scores
    for select to authenticated using (public.is_staff());

  -- managers link / unlink a fixture by hand; scores themselves come from the function
  drop policy if exists match_live_scores_manager_write on public.match_live_scores;
  create policy match_live_scores_manager_write on public.match_live_scores
    for all to authenticated using (public.is_manager()) with check (public.is_manager());

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_live_scores'
  ) then
    alter publication supabase_realtime add table public.match_live_scores;
  end if;
end;
$$;

-- ---------- is a football match near kick-off or in play? ----------
-- Window: kick-off from 3h ago to 15 minutes ahead (a match with extra time + penalties lasts ~2h45).
create or replace function public.live_scores_window_has_match()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.matches m
    join public.competitions c on c.id = m.competition_id
    join public.sports s on s.id = c.sport_id
    where m.start_at between now() - interval '180 minutes' and now() + interval '1 minute'
      and m.status not in ('cancelled', 'postponed')
      and (m.start_at >= now() - interval '130 minutes'
           or exists (select 1 from public.match_live_scores l
                      where l.match_id = m.id and l.status_short in ('1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE')))
      and lower(s.name) in ('bóng đá', 'bong da', 'football', 'soccer')
      and not exists (
        select 1 from public.match_live_scores l
        where l.match_id = m.id
          and (l.status_short in ('FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', 'AWD', 'WO')
               or (l.link_mode = 'manual' and l.api_fixture_id is null))
      )
  );
$$;

-- ---------- cron entry point ----------
create or replace function public.call_live_scores(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
  v_secret text;
begin
  if not p_force and not public.live_scores_window_has_match() then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'live_scores_url';
  if coalesce(v_url, '') = '' then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
    v_url := replace(v_url, '/functions/v1/purge-storage', '/functions/v1/live-scores');
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_key using 'reminders_key';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or v_url not like '%/functions/v1/live-scores%' or coalesce(v_secret, '') = '' then
    return;
  end if;

  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 20000)'
    using v_url,
          jsonb_strip_nulls(jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', v_secret,
            'apikey', nullif(v_key, ''),
            'Authorization', case when coalesce(v_key, '') <> '' then 'Bearer ' || v_key end
          )),
          '{}'::jsonb;
exception when others then
  raise warning 'call_live_scores failed: %', sqlerrm;
end;
$$;

revoke all on function public.live_scores_window_has_match() from public, anon, authenticated;
revoke all on function public.call_live_scores(boolean) from public, anon, authenticated;
grant execute on function public.live_scores_window_has_match() to service_role;
grant execute on function public.call_live_scores(boolean) to service_role;

-- ---------- cron job: every minute (the function itself limits API calls) ----------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice '0015: pg_cron is not enabled -> job live-scores skipped. Enable pg_cron + pg_net and re-run.';
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice '0015: pg_net is not enabled -> job live-scores skipped. Enable pg_net and re-run.';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'live-scores') then
    perform cron.unschedule('live-scores');
  end if;
  perform cron.schedule('live-scores', '* * * * *', 'select public.call_live_scores();');
end;
$$;

-- ---------- checks (run by hand) ----------
-- select jobname, schedule from cron.job where jobname = 'live-scores';
-- select public.call_live_scores(true);            -- one call now, even with no match in the window
-- select * from public.live_score_meta;            -- calls_today, last_error
-- select * from net._http_response order by created desc limit 5;

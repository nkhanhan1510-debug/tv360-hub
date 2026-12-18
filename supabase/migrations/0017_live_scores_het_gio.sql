-- 0017: live scores never stay "đang đá" (idempotent). Re-run safe.
-- Cause: the Edge Function read final scores with GET /fixtures?ids=, which API-Football's free plan refuses,
-- so a finished match kept its last live status (2H, 90+x') for good.
-- Fix, part 1 (Edge Function): a linked match that leaves the live list late in the match is marked FT/AET/PEN
-- with its last score, without another API request.
-- Fix, part 2 (this file): every 10 minutes, a match still shown live 3 hours after kick-off is marked
-- finished in the database (no API request). The first run also fixes rows that are already stuck.

create or replace function public.finish_stuck_live_scores()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.match_live_scores l
     set status_short = case l.status_short when 'P' then 'PEN' when 'ET' then 'AET' when 'BT' then 'AET' else 'FT' end,
         updated_at = now()
    from public.matches m
   where m.id = l.match_id
     and l.status_short in ('1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE')
     and m.start_at < now() - interval '180 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.finish_stuck_live_scores() from public, anon, authenticated;
grant execute on function public.finish_stuck_live_scores() to service_role;

-- ---------- cron job: every 10 minutes ----------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice '0017: pg_cron is not enabled -> job live-scores-finish skipped. Run select public.finish_stuck_live_scores(); by hand.';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'live-scores-finish') then
    perform cron.unschedule('live-scores-finish');
  end if;
  perform cron.schedule('live-scores-finish', '*/10 * * * *', 'select public.finish_stuck_live_scores();');
end;
$$;

-- fix rows already stuck now (for example the 5 Conference League matches of 18/12/2026)
select public.finish_stuck_live_scores();

-- ---------- checks (run by hand) ----------
-- select jobname, schedule from cron.job where jobname like 'live-scores%';
-- select status_short, count(*) from public.match_live_scores group by 1;

-- 0016: live-scores auth fix (idempotent). Re-run safe.
-- Cause: the function answered 401 to pg_cron although CRON_SECRET was set from Vault purge_secret, the same
-- symptom purge-storage had (see 0013): stray whitespace/newline in a Vault value can break the pg_net header.
-- Fix: trim Vault values, send the secret in BOTH header x-cron-secret and JSON body {"secret": ...}.
-- Adds call_live_scores_diag(): the function answers lengths + a match flag only (never values, no API request).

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

  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'live_scores_url';
  if coalesce(v_url, '') = '' then
    execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
    v_url := replace(v_url, '/functions/v1/purge-storage', '/functions/v1/live-scores');
  end if;
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_key using 'reminders_key';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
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
          jsonb_build_object('secret', v_secret);
exception when others then
  raise warning 'call_live_scores failed: %', sqlerrm;
end;
$$;

-- Diagnostics: returns the pg_net request id; read the reply with
--   select status_code, content from net._http_response where id = <id>;
create or replace function public.call_live_scores_diag()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
  v_secret text;
  v_id bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'live_scores_url';
  if coalesce(v_url, '') = '' then
    execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
    v_url := replace(v_url, '/functions/v1/purge-storage', '/functions/v1/live-scores');
  end if;
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_key using 'reminders_key';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or v_url not like '%/functions/v1/live-scores%' or coalesce(v_secret, '') = '' then
    return null;
  end if;
  v_url := v_url || case when position('?' in v_url) > 0 then '&diag=1' else '?diag=1' end;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 20000)'
    into v_id
    using v_url,
          jsonb_strip_nulls(jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', v_secret,
            'apikey', nullif(v_key, ''),
            'Authorization', case when coalesce(v_key, '') <> '' then 'Bearer ' || v_key end
          )),
          jsonb_build_object('secret', v_secret);
  return v_id;
exception when others then
  raise warning 'call_live_scores_diag failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.call_live_scores(boolean) from public, anon, authenticated;
revoke all on function public.call_live_scores_diag() from public, anon, authenticated;
grant execute on function public.call_live_scores(boolean) to service_role;
grant execute on function public.call_live_scores_diag() to service_role;

-- ---------- checks (run by hand) ----------
-- select public.call_live_scores_diag();                       -- then read net._http_response for that id
-- select public.call_live_scores(true);                        -- one real call
-- select status_code, content from net._http_response order by created desc limit 3;

-- 0013: purge-storage auth fix (idempotent). Re-run safe.
-- Cause: 401 from the Edge Function despite equal secrets -> stray whitespace/newline in vault values or header handling.
-- Fix: trim vault values, send secret in BOTH header x-purge-secret and JSON body {"secret": ...}; drop apikey/Authorization
-- (Edge Function is deployed with Verify JWT OFF, so reminders_key is no longer needed). Only call_purge_storage used reminders_key.

create or replace function public.call_purge_storage(p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  if not p_force and extract(day from (now() at time zone 'Asia/Ho_Chi_Minh')) <> 1 then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return;
  end if;

  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return;
  end if;

  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using v_url,
          jsonb_build_object('content-type', 'application/json', 'x-purge-secret', v_secret),
          jsonb_build_object('secret', v_secret);
exception when others then
  raise warning 'call_purge_storage failed: %', sqlerrm;
end;
$$;

-- Diagnostics: returns the pg_net request id; Edge Function replies with lengths + match flag only (no values).
create or replace function public.call_purge_storage_diag()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_id bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net')
     or to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;

  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_url using 'purge_storage_url';
  execute 'select btrim(decrypted_secret, E'' \t\r\n'') from vault.decrypted_secrets where name = $1 limit 1' into v_secret using 'purge_secret';
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;

  v_url := v_url || case when position('?' in v_url) > 0 then '&diag=1' else '?diag=1' end;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    into v_id
    using v_url,
          jsonb_build_object('content-type', 'application/json', 'x-purge-secret', v_secret),
          jsonb_build_object('secret', v_secret);
  return v_id;
exception when others then
  raise warning 'call_purge_storage_diag failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.call_purge_storage(boolean) from public, anon, authenticated;
revoke all on function public.call_purge_storage_diag() from public, anon, authenticated;
grant execute on function public.call_purge_storage(boolean) to service_role;
grant execute on function public.call_purge_storage_diag() to service_role;

-- ---------- Checklist (run manually in SQL editor) ----------
--  a) Re-run this file (0013).
--  b) Detect stray whitespace (compare with expected lengths: purge_secret 40):
--       select name, length(decrypted_secret) from vault.decrypted_secrets
--         where name in ('purge_secret','reminders_key','purge_storage_url');
--     Fix: select vault.update_secret(id, btrim(decrypted_secret, E' \t\r\n')) from vault.decrypted_secrets where name = '<name>';
--  c) Diag: select public.call_purge_storage_diag();   -- returns <id>
--       select status_code, content from net._http_response where id = <id>;   -- expect match:true
--  d) Real call: select public.call_purge_storage(true);  then check net._http_response / function logs.

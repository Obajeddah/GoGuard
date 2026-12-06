-- Schedule the two email cron endpoints from inside Postgres.
--
-- The app deliberately has no in-process scheduler: an email that failed once
-- must be retried even when no parent or office screen is open. pg_cron wakes
-- every five minutes; pg_net makes the authenticated POST.
--
-- One-time setup (run once in the Supabase SQL editor, with production values):
--
--   select vault.create_secret('https://your-production-site', 'goguard_site_url');
--   select vault.create_secret('<LOVABLE_CRON_SECRET>', 'goguard_cron_secret');
--
-- Or, without Vault:
--
--   alter database postgres set goguard.site_url = 'https://your-production-site';
--   alter database postgres set goguard.cron_secret = '<LOVABLE_CRON_SECRET>';
--
-- The secret is only read inside a SECURITY DEFINER function and is never
-- returned by the health view. If either value is missing the function is a
-- no-op, so an unconfigured environment does not spam errors.
--
-- Enable pg_cron and pg_net first in Supabase → Database → Extensions. If your
-- migration runner wraps files in a transaction and refuses CREATE EXTENSION,
-- enable the two extensions from the dashboard; the IF NOT EXISTS lines below
-- then do nothing.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.cron_runs (
  id bigint generated always as identity primary key,
  endpoint text not null,
  request_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists cron_runs_endpoint_created_idx
  on public.cron_runs(endpoint, created_at desc);
revoke all on public.cron_runs from public, anon, authenticated;
grant all on public.cron_runs to service_role;

create or replace function public.cron_setting(_key text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value text;
begin
  -- Database-level setting first: goguard.site_url, goguard.cron_secret.
  begin
    v_value := current_setting('goguard.' || _key, true);
  exception when others then
    v_value := null;
  end;

  -- Then Supabase Vault: goguard_site_url, goguard_cron_secret.
  if v_value is null or v_value = '' then
    begin
      execute format(
        'select decrypted_secret from vault.decrypted_secrets where name = %L limit 1',
        'goguard_' || _key
      ) into v_value;
    exception when others then
      v_value := null;
    end;
  end if;

  return nullif(btrim(v_value), '');
end;
$$;
revoke all on function public.cron_setting(text) from public, anon, authenticated;
grant execute on function public.cron_setting(text) to service_role;

create or replace function public.run_email_crons()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_site text := public.cron_setting('site_url');
  v_secret text := public.cron_setting('cron_secret');
  v_headers jsonb;
  v_request bigint;
begin
  if v_site is null or v_secret is null then
    return;
  end if;

  v_headers := jsonb_build_object(
    'Authorization', 'Bearer ' || v_secret,
    'Content-Type', 'application/json'
  );

  v_request := net.http_post(
    url := rtrim(v_site, '/') || '/api/cron/send-emails',
    body := '{}'::jsonb,
    headers := v_headers,
    timeout_milliseconds := 30000
  );
  insert into public.cron_runs(endpoint, request_id) values ('send-emails', v_request);

  v_request := net.http_post(
    url := rtrim(v_site, '/') || '/api/cron/instant-emails',
    body := '{}'::jsonb,
    headers := v_headers,
    timeout_milliseconds := 30000
  );
  insert into public.cron_runs(endpoint, request_id) values ('instant-emails', v_request);

  -- Small housekeeping: expired rate-limit windows and old cron rows.
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.cron_runs where created_at < now() - interval '30 days';
end;
$$;
revoke all on function public.run_email_crons() from public, anon, authenticated;
grant execute on function public.run_email_crons() to service_role;

-- Queue depth and last run, for an alert or the office health screen.
create or replace view public.email_cron_health as
select
  (select count(*) from public.gate_logs where emailed_at is null) as gate_pending,
  (select count(*) from public.transport_notices where emailed_at is null) as notices_pending,
  (select count(*) from public.bus_emergencies where emailed_at is null) as emergencies_pending,
  (select max(created_at) from public.cron_runs where endpoint = 'send-emails') as last_dispatch_at,
  (select max(created_at) from public.cron_runs where endpoint = 'instant-emails') as last_instant_at;
revoke all on public.email_cron_health from public, anon, authenticated;
grant select on public.email_cron_health to service_role;

-- Replace the job if this migration is re-run.
select cron.unschedule('goguard-email-crons')
where exists (select 1 from cron.job where jobname = 'goguard-email-crons');

select cron.schedule(
  'goguard-email-crons',
  '*/5 * * * *',
  'select public.run_email_crons()'
);

-- Phase 2 hardening: queue dead letters, inbox search support and location
-- retention.
--
-- Apply after 0030 and 0031. This file is safe to re-run.

-- 1. Instant-email dead letters ------------------------------------------------
-- A message that failed three times used to disappear because the selector
-- stopped at attempts < 3. Keep the row visible to the health view and to an
-- operator instead of silently dropping a family notice.
alter table public.instant_email_queue
  add column if not exists dead_lettered_at timestamptz;

create index if not exists instant_email_queue_dead_idx
  on public.instant_email_queue(dead_lettered_at desc)
  where dead_lettered_at is not null;

-- 2. Location history retention ------------------------------------------------
-- One row per ping per bus is the fastest-growing table. Delete in small
-- batches so a busy ride is never locked for long, and keep a global index for
-- the cutoff (the existing index starts with trip_id).
create index if not exists bus_trip_points_recorded_idx
  on public.bus_trip_points(recorded_at);

create or replace function public.prune_bus_trip_points(
  _keep_days integer default 14,
  _batch integer default 5000
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff timestamptz := now() - make_interval(days => greatest(_keep_days, 1));
  v_batch integer := greatest(_batch, 1);
  v_deleted bigint := 0;
  v_count bigint;
begin
  loop
    delete from public.bus_trip_points
    where ctid in (
      select ctid
      from public.bus_trip_points
      where recorded_at < v_cutoff
      limit v_batch
    );
    get diagnostics v_count = row_count;
    v_deleted := v_deleted + v_count;
    exit when v_count = 0;
  end loop;
  return v_deleted;
end;
$$;
revoke all on function public.prune_bus_trip_points(integer, integer)
  from public, anon, authenticated;
grant execute on function public.prune_bus_trip_points(integer, integer)
  to service_role;

-- Keep the queue health view useful after adding dead letters. Columns are
-- appended so this remains a valid CREATE OR REPLACE VIEW.
create or replace view public.email_cron_health as
select
  (select count(*) from public.gate_logs where emailed_at is null) as gate_pending,
  (select count(*) from public.transport_notices where emailed_at is null) as notices_pending,
  (select count(*) from public.bus_emergencies where emailed_at is null) as emergencies_pending,
  (select max(created_at) from public.cron_runs where endpoint = 'send-emails') as last_dispatch_at,
  (select max(created_at) from public.cron_runs where endpoint = 'instant-emails') as last_instant_at,
  (select count(*) from public.instant_email_queue where dead_lettered_at is not null) as instant_dead_letters,
  (select min(created_at) from public.instant_email_queue where processed_at is null and dead_lettered_at is null) as oldest_pending_at;
revoke all on public.email_cron_health from public, anon, authenticated;
grant select on public.email_cron_health to service_role;

-- 3. Daily retention job -------------------------------------------------------
-- pg_cron is optional here: if 0031 has not been applied yet (or the extension
-- is disabled), the function above is still available to call from the app or
-- a one-off maintenance task.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'goguard-prune-bus-points') then
      perform cron.unschedule('goguard-prune-bus-points');
    end if;
    perform cron.schedule(
      'goguard-prune-bus-points',
      '15 3 * * *',
      'select public.prune_bus_trip_points(14, 5000)'
    );
  end if;
end;
$$;

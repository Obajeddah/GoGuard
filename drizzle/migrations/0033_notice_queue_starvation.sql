-- Keep inbox-only notices from starving the email outbox.
--
-- `transport_notices` holds both deliverable rows (pupil ride notices and
-- office alerts) and inbox-only rows (school notes, parent messages, absences).
-- The sweep used to read every unhandled row in created_at order, so a backlog
-- of older inbox-only rows could fill every batch and the ride/office notices
-- behind them would never be reached. Filter at the query level and give the
-- pending scan its own partial index.

create index if not exists transport_notices_pending_idx
  on public.transport_notices(created_at)
  where emailed_at is null
    and kind in (
      'pupil_boarded',
      'pupil_dropped_off',
      'crew_change',
      'driver_emergency',
      'driver_logout',
      'driver_tamper',
      'driver_offline'
    );

-- Same columns as 0032, but count only notices the sender will actually mail.
create or replace view public.email_cron_health as
select
  (select count(*) from public.gate_logs where emailed_at is null) as gate_pending,
  (
    select count(*)
    from public.transport_notices
    where emailed_at is null
      and kind in (
        'pupil_boarded',
        'pupil_dropped_off',
        'crew_change',
        'driver_emergency',
        'driver_logout',
        'driver_tamper',
        'driver_offline'
      )
  ) as notices_pending,
  (select count(*) from public.bus_emergencies where emailed_at is null) as emergencies_pending,
  (select max(created_at) from public.cron_runs where endpoint = 'send-emails') as last_dispatch_at,
  (select max(created_at) from public.cron_runs where endpoint = 'instant-emails') as last_instant_at,
  (select count(*) from public.instant_email_queue where dead_lettered_at is not null) as instant_dead_letters,
  (select min(created_at) from public.instant_email_queue where processed_at is null and dead_lettered_at is null) as oldest_pending_at;
revoke all on public.email_cron_health from public, anon, authenticated;
grant select on public.email_cron_health to service_role;

-- Scale hardening for the parent hot path, shared rate limiting and
-- once-only ride alerts.
--
-- Safe to run more than once. Nothing here deletes a live record except
-- duplicate ride notices created by the old race, where the oldest copy is
-- kept and the exact same parent message is already present.

begin;

-- 1. A family link is shared by siblings ----------------------------------------
-- 0017 created members.parent_link_token as UNIQUE, but registration reuses one
-- token for every child in a family. The one-off repair in supabase/ was never
-- part of the migration chain, so a fresh database fails on the second sibling.
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.members'::regclass
       and contype = 'u'
       and pg_get_constraintdef(oid) = 'UNIQUE (parent_link_token)'
  loop
    execute format('alter table public.members drop constraint %I', c.conname);
    raise notice 'dropped unique constraint % on members.parent_link_token', c.conname;
  end loop;
end $$;

-- 2. Indexes the parent app actually queries -------------------------------------
create index if not exists members_org_parent_link_idx
  on public.members(org_id, parent_link_token);
create index if not exists members_org_parent_hash_idx
  on public.members(org_id, parent_email_hash);
create index if not exists gate_logs_member_time_idx
  on public.gate_logs(member_id, "timestamp" desc);
create index if not exists pupil_bus_logs_member_time_idx
  on public.pupil_bus_logs(member_id, "timestamp" desc);
create index if not exists pupil_bus_logs_trip_status_idx
  on public.pupil_bus_logs(trip_id, status);
create index if not exists transport_notices_member_created_idx
  on public.transport_notices(member_id, created_at desc);
create index if not exists transport_notices_org_kind_created_idx
  on public.transport_notices(org_id, kind, created_at desc);

-- 3. One arrival / boarding / drop-off row per pupil per ride --------------------
-- The old check-then-insert could duplicate under two crew phones. Keep the
-- oldest copy of any duplicate, then let the unique index make the race safe.
delete from public.transport_notices a
using public.transport_notices b
where a.ctid > b.ctid
  and a.trip_id = b.trip_id
  and a.member_id = b.member_id
  and a.kind = b.kind
  and a.kind in ('bus_arriving', 'pupil_boarded', 'pupil_dropped_off')
  and a.trip_id is not null
  and a.member_id is not null;

create unique index if not exists transport_notices_ride_event_once
  on public.transport_notices(trip_id, member_id, kind)
  where kind in ('bus_arriving', 'pupil_boarded', 'pupil_dropped_off')
    and trip_id is not null
    and member_id is not null;

-- The start-of-ride notice is one per ride, claimed before any push leaves.
create table if not exists public.bus_trip_announcements (
  trip_id uuid not null references public.bus_trips(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now(),
  primary key (trip_id, kind)
);
alter table public.bus_trip_announcements enable row level security;
revoke all on public.bus_trip_announcements from public, anon, authenticated;
grant all on public.bus_trip_announcements to service_role;

-- 4. Parent PWA tokens and push subscriptions are server-only --------------------
-- Every read/write goes through a service-role server function. The old
-- authenticated policies keyed on primary_email, which contact encryption
-- leaves empty, so the safest fix is to remove client access entirely.
revoke all on public.parent_pwa_tokens from public, anon, authenticated;
revoke all on public.push_subscriptions from public, anon, authenticated;
drop policy if exists "Parent views own PWA tokens" on public.parent_pwa_tokens;
drop policy if exists "Parent manages own push subscriptions" on public.push_subscriptions;

-- 5. OTP guessing needs a hard stop ---------------------------------------------
alter table public.parent_pwa_tokens
  add column if not exists otp_attempts integer not null default 0;
alter table public.parent_pwa_tokens
  add column if not exists otp_locked_until timestamptz;

-- 5b. One instant-email worker owns a queue row at a time ----------------------
alter table public.instant_email_queue
  add column if not exists claimed_at timestamptz;
create index if not exists instant_email_queue_claim_idx
  on public.instant_email_queue(processed_at, claimed_at)
  where processed_at is null;

-- 6. Shared rate-limit counter ---------------------------------------------------
-- One row per (bucket, hashed key). The function does the read-modify-write in a
-- single statement so two instances cannot both pass the last slot.
create table if not exists public.rate_limits (
  bucket text not null,
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, key)
);
create index if not exists rate_limits_window_idx on public.rate_limits(window_start);
revoke all on public.rate_limits from public, anon, authenticated;
grant all on public.rate_limits to service_role;

create or replace function public.consume_rate_limit(
  _bucket text,
  _key text,
  _limit integer,
  _window_ms integer
)
returns table(ok boolean, remaining integer, retry_after_ms integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval := make_interval(secs => (_window_ms::double precision / 1000.0));
  v_count integer;
  v_start timestamptz;
begin
  if _limit < 1 or _window_ms < 1 then
    return query select true, 0, 0;
    return;
  end if;

  insert into public.rate_limits as r (bucket, key, window_start, count)
  values (_bucket, _key, v_now, 1)
  on conflict (bucket, key) do update
    set count = case
          when r.window_start <= v_now - v_window then 1
          else r.count + 1
        end,
        window_start = case
          when r.window_start <= v_now - v_window then v_now
          else r.window_start
        end
  returning r.count, r.window_start into v_count, v_start;

  return query
    select
      v_count <= _limit,
      greatest(_limit - v_count, 0),
      case
        when v_count <= _limit then 0
        else greatest(
          0,
          ceil(extract(epoch from (v_start + v_window - v_now)) * 1000)::integer
        )
      end;
end;
$$;

revoke all on function public.consume_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer)
  to service_role;

commit;

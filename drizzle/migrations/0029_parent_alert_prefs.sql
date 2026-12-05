-- Per-family choice of which parent alerts are sent.
--
-- The settings screen writes one row per parent_link_token in the family, so a
-- parent who silences "the bus is near" still gets boarding and drop-off
-- notices (and the other way round). A family with no row keeps every alert on.

create table if not exists public.parent_alert_prefs (
  parent_link_token uuid primary key,
  bus_approaching boolean not null default true,
  ride_updates boolean not null default true,
  gate_scans boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.parent_alert_prefs enable row level security;

-- Only the service role reads or writes this table; parents change it through
-- the parent app's server functions.
grant all on public.parent_alert_prefs to service_role;

drop policy if exists "Service role manages alert preferences" on public.parent_alert_prefs;
create policy "Service role manages alert preferences" on public.parent_alert_prefs
for all to service_role using (true) with check (true);

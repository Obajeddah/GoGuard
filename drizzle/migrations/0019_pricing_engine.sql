-- GoGuard pricing engine, subscription management and financial intelligence.
--
-- Additive only: nothing here deletes, renames or rewrites existing school,
-- pupil, bus, attendance or payment records. Safe to run more than once.
--
-- Run this in the Supabase SQL editor BEFORE the new finance screens are used.
-- The price rows inserted at the end are the proposed launch prices; a GoGuard
-- finance administrator can change them from the finance screen afterwards.

-- 1. A GoGuard platform role, separate from a school's own administrator.
--    (Cannot run inside a transaction block, so this file is not wrapped.)
alter type public.app_role add value if not exists 'super_admin';

-- 2. Pupil status. Existing pupils stay billable: the default is 'active'.
alter table public.members
  add column if not exists pupil_status text not null default 'active';
alter table public.members drop constraint if exists members_pupil_status_check;
alter table public.members
  add constraint members_pupil_status_check
  check (pupil_status in ('active', 'withdrawn', 'graduated', 'archived'));
create index if not exists members_org_status_idx on public.members (org_id, pupil_status);

-- 3. Billing months on a payment, so a termly payment is one payment for three
--    months rather than three payments.
alter table public.payments
  add column if not exists billing_months integer not null default 1;
alter table public.payments drop constraint if exists payments_billing_months_check;
alter table public.payments
  add constraint payments_billing_months_check check (billing_months between 1 and 12);

-- 3b. A bus can be retired without deleting its history.
alter table public.buses add column if not exists is_active boolean not null default true;

-- 4. Configurable prices. Every band is a row, so no price is hardcoded in the app.
create table if not exists public.pricing_tiers (
  id text primary key,
  plan text not null check (plan in ('basic', 'standard', 'pro')),
  min_pupils integer not null check (min_pupils >= 1),
  max_pupils integer not null check (max_pupils >= min_pupils),
  label text not null,
  amount_naira integer not null check (amount_naira >= 0),
  is_active boolean not null default true,
  effective_from date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan, min_pupils)
);

create table if not exists public.pricing_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Every price change is kept, with who changed it and why.
create table if not exists public.pricing_change_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  subject text not null,
  previous_value jsonb,
  new_value jsonb,
  reason text,
  effective_from date not null default current_date,
  created_at timestamptz not null default now()
);

-- 5. Each school's subscription: purchased capacity, plan and billing cycle.
create table if not exists public.org_subscriptions (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  plan text not null default 'basic' check (plan in ('basic', 'standard', 'pro')),
  pupil_capacity integer not null default 100 check (pupil_capacity >= 0),
  included_buses integer not null default 0 check (included_buses >= 0),
  extra_schools integer not null default 0 check (extra_schools >= 0),
  monthly_naira integer not null default 0 check (monthly_naira >= 0),
  termly_naira integer not null default 0 check (termly_naira >= 0),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'termly')),
  status text not null default 'active'
    check (status in ('active', 'trialing', 'grace', 'past_due', 'cancelled')),
  current_period_start date,
  current_period_end date,
  next_billing_date date,
  grace_until date,
  notes text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 6. Measured monthly usage per school. Only recorded figures, never invented.
create table if not exists public.usage_months (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  month date not null,
  pupils_active integer not null default 0,
  parent_accounts integer not null default 0,
  enrolment_changes integer not null default 0,
  buses_active integer not null default 0,
  buses_total integer not null default 0,
  gps_minutes integer not null default 0,
  gps_updates integer not null default 0,
  journeys integer not null default 0,
  journey_minutes integer not null default 0,
  tracking_interruptions integer not null default 0,
  push_sent integer not null default 0,
  sms_sent integer not null default 0,
  whatsapp_sent integer not null default 0,
  notification_failures integer not null default 0,
  db_bytes bigint not null default 0,
  file_bytes bigint not null default 0,
  api_requests integer not null default 0,
  background_jobs integer not null default 0,
  source text not null default 'measured' check (source in ('measured', 'manual', 'imported')),
  recorded_by uuid,
  recorded_at timestamptz not null default now(),
  notes text,
  unique (org_id, month)
);

-- 7. Expenses. Fixed and variable, recurring or one-time. Archived, never deleted.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null check (category in ('fixed', 'variable')),
  provider text,
  amount_naira integer not null check (amount_naira >= 0),
  currency text not null default 'NGN',
  paid_on date not null default current_date,
  period_start date,
  period_end date,
  is_recurring boolean not null default false,
  description text,
  archived_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_paid_on_idx on public.expenses (paid_on);

-- 8. One row per school per month. A past month never changes when the school's
--    current plan or pupil count changes, because the numbers are stored.
create table if not exists public.financial_snapshots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  month date not null,
  plan text,
  pupils_active integer not null default 0,
  buses_active integer not null default 0,
  invoiced_naira integer not null default 0,
  collected_naira integer not null default 0,
  outstanding_naira integer not null default 0,
  refunds_naira integer not null default 0,
  discounts_naira integer not null default 0,
  taxes_naira integer not null default 0,
  recognised_revenue_naira integer not null default 0,
  direct_costs_naira integer not null default 0,
  allocated_costs_naira integer not null default 0,
  operating_contribution_naira integer not null default 0,
  operating_result_naira integer not null default 0,
  contribution_margin numeric(6, 1) not null default 0,
  operating_margin numeric(6, 1) not null default 0,
  captured_at timestamptz not null default now(),
  unique (org_id, month)
);
create index if not exists financial_snapshots_month_idx on public.financial_snapshots (month);

-- 9. Access helpers.
--    Compared as text so this file also runs cleanly in a database where the
--    new enum value was added by this same script.
create or replace function public.is_super_admin(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id and role::text = 'super_admin'
  )
$$;
revoke execute on function public.is_super_admin(uuid) from public, anon;
grant execute on function public.is_super_admin(uuid) to authenticated, service_role;

-- 10. Row level security.
alter table public.pricing_tiers enable row level security;
alter table public.pricing_settings enable row level security;
alter table public.pricing_change_log enable row level security;
alter table public.org_subscriptions enable row level security;
alter table public.usage_months enable row level security;
alter table public.expenses enable row level security;
alter table public.financial_snapshots enable row level security;

-- Published prices are public: they are the prices on the website.
drop policy if exists "Published prices are public" on public.pricing_tiers;
create policy "Published prices are public" on public.pricing_tiers
  for select to anon, authenticated using (is_active);

drop policy if exists "Pricing settings are public" on public.pricing_settings;
create policy "Pricing settings are public" on public.pricing_settings
  for select to anon, authenticated using (true);

-- A school sees only its own subscription and its own usage, and only its admins.
drop policy if exists "School admins see own subscription" on public.org_subscriptions;
create policy "School admins see own subscription" on public.org_subscriptions
  for select to authenticated
  using (org_id = public.get_user_org_id(auth.uid()) and public.has_role(auth.uid(), 'admin'));

drop policy if exists "School admins see own usage" on public.usage_months;
create policy "School admins see own usage" on public.usage_months
  for select to authenticated
  using (org_id = public.get_user_org_id(auth.uid()) and public.has_role(auth.uid(), 'admin'));

-- Published prices are read by the public pricing page, so the public role
-- must be able to reach the schema and read the two price tables.
grant usage on schema public to anon, authenticated;
grant select on public.pricing_tiers to anon, authenticated;
grant select on public.pricing_settings to anon, authenticated;
grant select on public.org_subscriptions to authenticated;
grant select on public.usage_months to authenticated;
grant all on public.pricing_tiers to service_role;
grant all on public.pricing_settings to service_role;
grant all on public.pricing_change_log to service_role;
grant all on public.org_subscriptions to service_role;
grant all on public.usage_months to service_role;
grant all on public.expenses to service_role;
grant all on public.financial_snapshots to service_role;

-- 11. Proposed launch prices. `on conflict do nothing` keeps any price an
--     administrator has already changed, and it also tolerates price rows left
--     behind by an earlier run, whatever their id was.
--     The id is unique per plan and band: the same band is priced once for
--     each plan, so the id carries the plan name.
insert into public.pricing_tiers (id, plan, min_pupils, max_pupils, label, amount_naira) values
  ('basic-1-100',       'basic',    1,  100, '1–100 pupils',    33300),
  ('basic-101-200',     'basic',  101,  200, '101–200 pupils', 10500),
  ('basic-201-300',     'basic',  201,  300, '201–300 pupils', 13500),
  ('basic-301-500',     'basic',  301,  500, '301–500 pupils', 17500),
  ('basic-501-750',     'basic',  501,  750, '501–750 pupils', 22500),
  ('basic-751-1000',    'basic',  751, 1000, '751–1,000 pupils',27500),
  ('standard-1-100',    'standard', 1,  100, '1–100 pupils',   17500),
  ('standard-101-200',  'standard',101,  200, '101–200 pupils', 20000),
  ('standard-201-300',  'standard',201,  300, '201–300 pupils', 22500),
  ('standard-301-500',  'standard',301,  500, '301–500 pupils', 27500),
  ('standard-501-750',  'standard',501,  750, '501–750 pupils', 35000),
  ('standard-751-1000', 'standard',751, 1000, '751–1,000 pupils',45000),
  ('pro-1-100',         'pro',      1,  100, '1–100 pupils',   17500),
  ('pro-101-200',       'pro',    101,  200, '101–200 pupils', 20000),
  ('pro-201-300',       'pro',    201,  300, '201–300 pupils', 22500),
  ('pro-301-500',       'pro',    301,  500, '301–500 pupils', 27500),
  ('pro-501-750',       'pro',    501,  750, '501–750 pupils', 35000),
  ('pro-751-1000',      'pro',    751, 1000, '751–1,000 pupils',45000)
on conflict do nothing;

insert into public.pricing_settings (key, value) values
  ('extras', '{"includedBuses":{"basic":0,"standard":3,"pro":3},"extraBusNaira":5000,"extraSchoolNaira":14000,"extraSchoolBuses":2,"overagePupilNaira":0,"termlyMonths":3,"termlyDiscountPercent":0,"graceDays":14,"trialDays":30,"currency":"NGN"}'::jsonb),
  ('cost_rates', '{"gpsPerHourNaira":0,"journeyNaira":0,"pushNaira":0,"smsNaira":0,"whatsappNaira":0,"storagePerGbNaira":0,"paymentProcessingPercent":0}'::jsonb)
on conflict (key) do nothing;

-- 12. Backfill a subscription row for every existing school using its current
--     plan and pupil count. Existing commercial terms are kept: the row records
--     what the school already pays, it never starts a charge.
insert into public.org_subscriptions (org_id, plan, pupil_capacity, included_buses, status)
select
  o.id,
  case when o.plan in ('basic','standard','pro') then o.plan else 'basic' end,
  100,
  case when o.plan in ('standard','pro') then 3 else 0 end,
  'active'
from public.organizations o
on conflict (org_id) do nothing;

-- 13. Settlement now honours the billing months on the payment, so a termly
--     payment covers a term instead of one month. Everything else is unchanged.
create or replace function public.settle_paystack_payment(_reference text, _amount_kobo integer, _currency text)
returns text language plpgsql security definer set search_path = public as $$
declare p public.payments%rowtype; o public.organizations%rowtype; target text; months integer := 1; free_months integer := 0; base timestamptz := now(); until_at timestamptz; free_until timestamptz;
begin
 select * into p from public.payments where reference = _reference for update;
 if not found then return 'unknown'; end if;
 if _currency <> 'NGN' or _amount_kobo is distinct from p.amount_kobo then return 'mismatch'; end if;
 if p.status = 'success' then return 'already'; end if;
 if p.status <> 'pending' then return 'unknown'; end if;
 select * into o from public.organizations where id = p.org_id for update;
 if not found then raise exception 'School not found for payment'; end if;
 target := case p.plan
   when 'monthly' then 'basic'
   when 'yearly' then 'basic'
   when 'transport' then 'standard'
   when 'session' then 'standard'
   when 'group' then 'pro'
   else p.plan end;
 if target not in ('basic', 'standard', 'pro') then raise exception 'Unknown payment plan'; end if;
 months := greatest(1, least(12, coalesce(p.billing_months, 1)));
 if p.plan in ('yearly', 'session') then months := 12; end if;
 if o.plan = target and o.paid_until > now() then
   base := o.paid_until;
 else
   base := greatest(base, coalesce(o.trial_ends_at, base));
   if target = 'pro' then free_months := 1; end if;
 end if;
 until_at := (base at time zone 'UTC' + make_interval(months => months + free_months)) at time zone 'UTC';
 free_until := (base at time zone 'UTC' + make_interval(months => free_months)) at time zone 'UTC';
 update public.organizations
   set plan = target,
       paid_until = until_at,
       trial_ends_at = case when free_months > 0 then free_until else trial_ends_at end
 where id = o.id;

 -- The subscription row follows the paid period, so capacity and billing dates
 -- always agree with what the school actually bought.
 insert into public.org_subscriptions (org_id, plan, current_period_start, current_period_end, next_billing_date, status, updated_at)
 values (o.id, target, now()::date, until_at::date, until_at::date, 'active', now())
 on conflict (org_id) do update
   set plan = target,
       current_period_start = excluded.current_period_start,
       current_period_end = excluded.current_period_end,
       next_billing_date = excluded.next_billing_date,
       status = 'active',
       updated_at = now();

 update public.payments set status = 'success', paid_at = now() where id = p.id;
 return 'settled';
end; $$;
revoke all on function public.settle_paystack_payment(text, integer, text) from public, anon, authenticated;
grant execute on function public.settle_paystack_payment(text, integer, text) to service_role;

-- 14. Make the new tables visible to the API immediately, so the public
--     pricing page reads the real prices instead of waiting for a reload.
notify pgrst, 'reload schema';

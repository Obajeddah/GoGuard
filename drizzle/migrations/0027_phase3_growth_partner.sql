-- GoGuard Growth Partner Platform — Phase 3: school acquisition, pipeline, territories,
-- commissions ledger, rewards, wallets, notifications, activity logs, tasks.
--
-- Additive only: nothing here deletes, renames or rewrites existing school, pupil,
-- bus, attendance, payment or Phase 2 marketer records. Safe to run more than once.
--
-- Naming is ALIGNED to the live Phase 2 schema already in production:
--   * payout_requests  (live)  ==  marketer_withdrawals  (brief name)  -> NOT duplicated;
--     a compatibility VIEW marketer_withdrawals is provided below.
--   * pricing_settings key 'commission' + commission_change_log  (live)  ==
--     growth_commission_configurations  (brief name)  -> NOT duplicated; documented below.
--   * marketer_id (GG-MKT-XXXX) on marketer_profiles IS the referral code (live)  ==
--     marketer_referral_codes  (brief name)  -> table still created for additional/secondary
--     codes, but the primary code is always marketer_profiles.marketer_id.
--   * organizations.referred_by_marketer_id  (live)  ==  school acquisition attribution link.
--
-- Postgres does not allow adding an enum value inside a transaction block, so this
-- file is NOT wrapped in a transaction (matching the project's convention from 0019).

-- ============================================================
-- 0. Enhance existing Phase 2 tables (additive columns only)
-- ============================================================

-- Territories reference on marketer profiles (primary territory assignment).
alter table public.marketer_profiles
  add column if not exists primary_territory_id uuid,
  add column if not exists last_activity_at timestamptz,
  add column if not exists performance_tier text default 'standard'
    check (performance_tier in ('standard', 'silver', 'gold', 'platinum')),
  add column if not exists fraud_flag boolean not null default false,
  add column if not exists fraud_reason text;

-- Territory id on marketer_territories (link to global territories table created below).
-- Added here as nullable; FK added after territories table exists.

-- ============================================================
-- 1. Global territories (map + territory management). Seed: Ayobo, Ipaja, Command, Baruwa.
-- ============================================================
create table if not exists public.territories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  state text not null default 'Lagos',
  lga text,
  center_lat double precision,
  center_lng double precision,
  polygon_geojson jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists territories_name_idx on public.territories (name);
create index if not exists territories_state_idx on public.territories (state);

insert into public.territories (name, state, lga, center_lat, center_lng)
values
  ('Ayobo',   'Lagos', 'Alimosho', 6.6167, 3.2500),
  ('Ipaja',   'Lagos', 'Alimosho', 6.6000, 3.2667),
  ('Command', 'Lagos', 'Alimosho', 6.6333, 3.2333),
  ('Baruwa',  'Lagos', 'Alimosho', 6.6083, 3.2417)
on conflict (name) do nothing;

-- Link marketer_territories to territories (additive).
alter table public.marketer_territories
  add column if not exists territory_id uuid references public.territories(id) on delete set null;

create index if not exists marketer_territories_territory_id_idx
  on public.marketer_territories (territory_id);

-- FK from marketer_profiles.primary_territory_id -> territories (additive, idempotent-ish).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'marketer_profiles_primary_territory_id_fkey'
  ) then
    alter table public.marketer_profiles
      add constraint marketer_profiles_primary_territory_id_fkey
      foreign key (primary_territory_id) references public.territories(id) on delete set null;
  end if;
end $$;

-- ============================================================
-- 2. Marketer referral codes (secondary/additional codes; primary = marketer_id).
-- ============================================================
create table if not exists public.marketer_referral_codes (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  code text not null unique,
  is_primary boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists marketer_referral_codes_marketer_id_idx
  on public.marketer_referral_codes (marketer_id);
create index if not exists marketer_referral_codes_code_idx
  on public.marketer_referral_codes (code);

-- Backfill: one primary referral code per existing marketer (idempotent).
insert into public.marketer_referral_codes (marketer_id, code, is_primary)
select mp.id, mp.marketer_id, true
from public.marketer_profiles mp
where not exists (
  select 1 from public.marketer_referral_codes mrc
  where mrc.marketer_id = mp.id and mrc.is_primary = true
)
on conflict (code) do nothing;

-- ============================================================
-- 3. Single school-acquisition table (pipeline + attribution + fraud evidence).
--    11-stage pipeline. GPS is evidence only, never conclusive proof.
-- ============================================================
create table if not exists public.school_acquisition_attributions (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  school_name text not null,
  contact_name text,
  contact_email text,
  contact_phone text,
  territory_id uuid references public.territories(id) on delete set null,
  pipeline_stage text not null default 'lead_identified'
    check (pipeline_stage in (
      'lead_identified', 'contacted', 'demo_scheduled', 'demo_done',
      'proposal_sent', 'negotiation', 'verbal_commit', 'registered',
      'payment_received', 'onboarded', 'active'
    )),
  status text not null default 'open'
    check (status in ('open', 'won', 'lost', 'duplicate', 'disputed')),
  notes text,
  -- Fraud safeguards (evidence only; never conclusive on its own).
  duplicate_check_hash text,
  is_duplicate boolean not null default false,
  duplicate_of_id uuid references public.school_acquisition_attributions(id) on delete set null,
  gps_lat double precision,
  gps_lng double precision,
  gps_accuracy_m double precision,
  gps_captured_at timestamptz,
  ip_address inet,
  device_fingerprint text,
  fraud_flag boolean not null default false,
  fraud_reason text,
  -- Commission linkage.
  commission_naira integer,
  commission_status text default 'pending'
    check (commission_status in ('pending', 'approved', 'paid', 'clawed_back', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create index if not exists saa_marketer_id_idx on public.school_acquisition_attributions (marketer_id);
create index if not exists saa_org_id_idx on public.school_acquisition_attributions (organization_id);
create index if not exists saa_territory_id_idx on public.school_acquisition_attributions (territory_id);
create index if not exists saa_stage_idx on public.school_acquisition_attributions (pipeline_stage);
create index if not exists saa_status_idx on public.school_acquisition_attributions (status);
create index if not exists saa_duplicate_hash_idx on public.school_acquisition_attributions (duplicate_check_hash);

-- ============================================================
-- 4. Marketer tasks + submissions.
-- ============================================================
create table if not exists public.marketer_tasks (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid references public.marketer_profiles(id) on delete cascade,
  assigned_by uuid references auth.users(id),
  title text not null,
  description text,
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'submitted', 'completed', 'cancelled')),
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists marketer_tasks_marketer_id_idx on public.marketer_tasks (marketer_id);
create index if not exists marketer_tasks_status_idx on public.marketer_tasks (status);
create index if not exists marketer_tasks_due_at_idx on public.marketer_tasks (due_at);

create table if not exists public.marketer_task_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.marketer_tasks(id) on delete cascade,
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  submission_text text,
  file_url text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now()
);

create index if not exists mts_task_id_idx on public.marketer_task_submissions (task_id);
create index if not exists mts_marketer_id_idx on public.marketer_task_submissions (marketer_id);
create index if not exists mts_status_idx on public.marketer_task_submissions (status);

-- ============================================================
-- 5. Commission ledger (per acquisition/payment event).
-- ============================================================
create table if not exists public.marketer_commissions (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  attribution_id uuid references public.school_acquisition_attributions(id) on delete set null,
  amount_naira integer not null check (amount_naira >= 0),
  commission_type text not null default 'new'
    check (commission_type in ('new', 'renewal', 'bonus', 'clawback')),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'paid', 'clawed_back', 'cancelled')),
  payout_request_id uuid references public.payout_requests(id) on delete set null,
  payment_reference text,
  notes text,
  approved_at timestamptz,
  paid_at timestamptz,
  clawed_back_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mc_marketer_id_idx on public.marketer_commissions (marketer_id);
create index if not exists mc_org_id_idx on public.marketer_commissions (organization_id);
create index if not exists mc_status_idx on public.marketer_commissions (status);
create index if not exists mc_payout_request_id_idx on public.marketer_commissions (payout_request_id);

-- ============================================================
-- 6. School size rewards (pupil-count bonus tiers).
-- ============================================================
create table if not exists public.marketer_school_size_rewards (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  attribution_id uuid references public.school_acquisition_attributions(id) on delete set null,
  pupil_count integer not null check (pupil_count >= 0),
  reward_tier text,
  reward_amount_naira integer not null default 0 check (reward_amount_naira >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mssr_marketer_id_idx on public.marketer_school_size_rewards (marketer_id);
create index if not exists mssr_org_id_idx on public.marketer_school_size_rewards (organization_id);

-- ============================================================
-- 7. Wallet / ledger transactions per marketer.
-- ============================================================
create table if not exists public.marketer_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  transaction_type text not null
    check (transaction_type in ('credit', 'debit', 'adjustment', 'clawback')),
  amount_naira integer not null,
  balance_after_naira integer,
  reference_type text,
  reference_id uuid,
  description text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists mwt_marketer_id_idx on public.marketer_wallet_transactions (marketer_id);
create index if not exists mwt_created_at_idx on public.marketer_wallet_transactions (created_at);
create index if not exists mwt_reference_idx on public.marketer_wallet_transactions (reference_type, reference_id);

-- ============================================================
-- 8. Notifications to marketers.
-- ============================================================
create table if not exists public.marketer_notifications (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  title text not null,
  body text,
  notification_type text not null default 'info'
    check (notification_type in ('info', 'approval', 'rejection', 'commission', 'payout', 'task', 'fraud', 'system')),
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mn_marketer_id_idx on public.marketer_notifications (marketer_id);
create index if not exists mn_read_at_idx on public.marketer_notifications (read_at);
create index if not exists mn_created_at_idx on public.marketer_notifications (created_at);

-- ============================================================
-- 9. Activity / audit log (fraud + operational audit).
-- ============================================================
create table if not exists public.marketer_activity_logs (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid references public.marketer_profiles(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id uuid,
  metadata jsonb default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists mal_marketer_id_idx on public.marketer_activity_logs (marketer_id);
create index if not exists mal_actor_id_idx on public.marketer_activity_logs (actor_id);
create index if not exists mal_action_idx on public.marketer_activity_logs (action);
create index if not exists mal_created_at_idx on public.marketer_activity_logs (created_at);

-- ============================================================
-- 10. Compatibility view: marketer_withdrawals -> payout_requests (live name).
-- ============================================================
create or replace view public.marketer_withdrawals
  with (security_invoker = true) as
  select
    id, marketer_id, amount_naira, status, bank_name, bank_account_number,
    bank_account_name, notes, admin_notes, requested_at, reviewed_by,
    reviewed_at, paid_at, created_at, updated_at
  from public.payout_requests;

-- ============================================================
-- 11. RLS policies (additive).
-- ============================================================
alter table public.territories enable row level security;
alter table public.marketer_referral_codes enable row level security;
alter table public.school_acquisition_attributions enable row level security;
alter table public.marketer_tasks enable row level security;
alter table public.marketer_task_submissions enable row level security;
alter table public.marketer_commissions enable row level security;
alter table public.marketer_school_size_rewards enable row level security;
alter table public.marketer_wallet_transactions enable row level security;
alter table public.marketer_notifications enable row level security;
alter table public.marketer_activity_logs enable row level security;

-- territories: readable by all authenticated; writable by admins.
drop policy if exists "Authenticated read territories" on public.territories;
create policy "Authenticated read territories" on public.territories
  for select to authenticated using (true);

drop policy if exists "Admins manage territories" on public.territories;
create policy "Admins manage territories" on public.territories
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_referral_codes: marketer reads own; admin reads all.
drop policy if exists "Marketers read own referral codes" on public.marketer_referral_codes;
create policy "Marketers read own referral codes" on public.marketer_referral_codes
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage referral codes" on public.marketer_referral_codes;
create policy "Admins manage referral codes" on public.marketer_referral_codes
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- school_acquisition_attributions: marketer reads/inserts own; admin reads all.
drop policy if exists "Marketers read own attributions" on public.school_acquisition_attributions;
create policy "Marketers read own attributions" on public.school_acquisition_attributions
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Marketers insert own attributions" on public.school_acquisition_attributions;
create policy "Marketers insert own attributions" on public.school_acquisition_attributions
  for insert to authenticated
  with check (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Marketers update own attributions" on public.school_acquisition_attributions;
create policy "Marketers update own attributions" on public.school_acquisition_attributions
  for update to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()))
  with check (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins read all attributions" on public.school_acquisition_attributions;
create policy "Admins read all attributions" on public.school_acquisition_attributions
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

drop policy if exists "Admins manage attributions" on public.school_acquisition_attributions;
create policy "Admins manage attributions" on public.school_acquisition_attributions
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_tasks: marketer reads own; admin manages all.
drop policy if exists "Marketers read own tasks" on public.marketer_tasks;
create policy "Marketers read own tasks" on public.marketer_tasks
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage tasks" on public.marketer_tasks;
create policy "Admins manage tasks" on public.marketer_tasks
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_task_submissions.
drop policy if exists "Marketers read own submissions" on public.marketer_task_submissions;
create policy "Marketers read own submissions" on public.marketer_task_submissions
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Marketers insert own submissions" on public.marketer_task_submissions;
create policy "Marketers insert own submissions" on public.marketer_task_submissions
  for insert to authenticated
  with check (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage submissions" on public.marketer_task_submissions;
create policy "Admins manage submissions" on public.marketer_task_submissions
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_commissions.
drop policy if exists "Marketers read own commissions" on public.marketer_commissions;
create policy "Marketers read own commissions" on public.marketer_commissions
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage commissions" on public.marketer_commissions;
create policy "Admins manage commissions" on public.marketer_commissions
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_school_size_rewards.
drop policy if exists "Marketers read own rewards" on public.marketer_school_size_rewards;
create policy "Marketers read own rewards" on public.marketer_school_size_rewards
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage rewards" on public.marketer_school_size_rewards;
create policy "Admins manage rewards" on public.marketer_school_size_rewards
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_wallet_transactions.
drop policy if exists "Marketers read own wallet tx" on public.marketer_wallet_transactions;
create policy "Marketers read own wallet tx" on public.marketer_wallet_transactions
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage wallet tx" on public.marketer_wallet_transactions;
create policy "Admins manage wallet tx" on public.marketer_wallet_transactions
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_notifications: marketer reads/updates own (mark read).
drop policy if exists "Marketers read own notifications" on public.marketer_notifications;
create policy "Marketers read own notifications" on public.marketer_notifications
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Marketers update own notifications" on public.marketer_notifications;
create policy "Marketers update own notifications" on public.marketer_notifications
  for update to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()))
  with check (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins manage notifications" on public.marketer_notifications;
create policy "Admins manage notifications" on public.marketer_notifications
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- marketer_activity_logs: marketer reads own; admin reads all; inserts via service role.
drop policy if exists "Marketers read own activity" on public.marketer_activity_logs;
create policy "Marketers read own activity" on public.marketer_activity_logs
  for select to authenticated
  using (marketer_id in (select id from public.marketer_profiles where user_id = auth.uid()));

drop policy if exists "Admins read all activity" on public.marketer_activity_logs;
create policy "Admins read all activity" on public.marketer_activity_logs
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'));

-- ============================================================
-- 12. Grants (service_role full access).
-- ============================================================
grant all on public.territories to service_role;
grant all on public.marketer_referral_codes to service_role;
grant all on public.school_acquisition_attributions to service_role;
grant all on public.marketer_tasks to service_role;
grant all on public.marketer_task_submissions to service_role;
grant all on public.marketer_commissions to service_role;
grant all on public.marketer_school_size_rewards to service_role;
grant all on public.marketer_wallet_transactions to service_role;
grant all on public.marketer_notifications to service_role;
grant all on public.marketer_activity_logs to service_role;
grant select on public.marketer_withdrawals to authenticated, service_role;

grant usage on all sequences in schema public to service_role;

notify pgrst, 'reload schema';

-- ============================================================
-- NOTES (alignment to live schema)
-- ============================================================
-- * growth_commission_configurations (brief) is NOT created: live stores commission
--   config in pricing_settings (key = 'commission') and audits changes in
--   commission_change_log. Use those.
-- * marketer_withdrawals (brief) is NOT created as a table: live uses
--   payout_requests. A compatibility VIEW marketer_withdrawals is provided above.
-- * marketer_referral_codes: primary code is marketer_profiles.marketer_id
--   (GG-MKT-XXXX); this table holds optional secondary codes.
-- * school_acquisition_attributions is the single school-acquisition table; GPS
--   fields are evidence only and never treated as conclusive proof of territory.
-- * Fraud safeguards are enforced via columns (duplicate_check_hash, is_duplicate,
--   fraud_flag, fraud_reason, gps_*, ip_address, device_fingerprint) plus
--   marketer_activity_logs audit trail and RLS scoping. Application-level checks
--   (rate limits, duplicate detection, cross-marketer conflict) live in server fns.
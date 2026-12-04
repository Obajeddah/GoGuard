-- GoGuard Growth Partner Platform — Phase 2.2: marketer referral attribution.
--
-- Additive only: nothing here deletes, renames or rewrites existing records.

-- 1. Add referred_by_marketer_id to organizations (nullable, links to marketer_profiles).
alter table public.organizations
  add column if not exists referred_by_marketer_id uuid references public.marketer_profiles(id) on delete set null;

create index if not exists organizations_referred_by_marketer_idx
  on public.organizations (referred_by_marketer_id);

-- 2. Add referral stats columns to marketer_profiles.
alter table public.marketer_profiles
  add column if not exists schools_acquired integer not null default 0,
  add column if not exists total_commission_naira integer not null default 0,
  add column if not exists pending_commission_naira integer not null default 0;

notify pgrst, 'reload schema';
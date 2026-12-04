-- GoGuard Growth Partner Platform — Phase 2: marketer role and growth tables.
--
-- Additive only: nothing here deletes, renames or rewrites existing school,
-- pupil, bus, attendance or payment records. Safe to run more than once.
--
-- Postgres does not allow adding an enum value inside a transaction block,
-- so this file is NOT wrapped in a transaction (matching the project's
-- convention from migration 0019).

-- 1. Add 'marketer' to the app_role enum (additive, idempotent).
alter type public.app_role add value if not exists 'marketer';

-- 2. Marketer profiles: user-scoped, not school-scoped.
create table if not exists public.marketer_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  marketer_id text not null unique,
  full_name text not null,
  email text not null,
  phone text,
  whatsapp text,
  residential_address text,
  state text,
  lga text,
  preferred_territory text,
  profile_photo_url text,
  bank_name text,
  bank_account_number text,
  bank_account_name text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'suspended', 'terminated')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  suspended_at timestamptz,
  terminated_at timestamptz,
  suspension_reason text,
  termination_reason text,
  notification_preferences jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id)
);

create index if not exists marketer_profiles_user_id_idx on public.marketer_profiles (user_id);
create index if not exists marketer_profiles_status_idx on public.marketer_profiles (status);
create index if not exists marketer_profiles_marketer_id_idx on public.marketer_profiles (marketer_id);

-- 3. Marketer territories (optional, for future territory management).
create table if not exists public.marketer_territories (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  territory_name text not null,
  state text,
  lga text,
  created_at timestamptz not null default now()
);

create index if not exists marketer_territories_marketer_id_idx on public.marketer_territories (marketer_id);

-- 4. Commission configuration audit table (follows pricing_change_log pattern).
--    Commission config itself lives in pricing_settings under 'commission' key.
--    This table records every change for audit purposes.
create table if not exists public.commission_change_log (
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

-- 5. Marketer ID sequence (GG-MKT-0001 style, generated in DB).
create sequence if not exists public.marketer_id_seq start with 1;

create or replace function public.generate_marketer_id()
returns text
language plpgsql
as $$
declare
  next_val bigint;
begin
  next_val := nextval('public.marketer_id_seq');
  return 'GG-MKT-' || lpad(next_val::text, 4, '0');
end;
$$;

-- 6. Trigger to auto-generate marketer_id on insert.
create or replace function public.set_marketer_id()
returns trigger
language plpgsql
as $$
begin
  if NEW.marketer_id is null or NEW.marketer_id = '' then
    NEW.marketer_id := public.generate_marketer_id();
  end if;
  return NEW;
end;
$$;

drop trigger if exists set_marketer_id_trigger on public.marketer_profiles;
create trigger set_marketer_id_trigger
  before insert on public.marketer_profiles
  for each row
  execute function public.set_marketer_id();

-- 7. RLS policies for marketer-scoped reads.
alter table public.marketer_profiles enable row level security;
alter table public.marketer_territories enable row level security;
alter table public.commission_change_log enable row level security;

-- A marketer can read their own profile.
drop policy if exists "Marketers read own profile" on public.marketer_profiles;
create policy "Marketers read own profile" on public.marketer_profiles
  for select to authenticated
  using (user_id = auth.uid());

-- A marketer can update their own profile (contact details, bank info, photo).
drop policy if exists "Marketers update own profile" on public.marketer_profiles;
create policy "Marketers update own profile" on public.marketer_profiles
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Admins and super admins can read all marketer profiles.
drop policy if exists "Admins read all marketer profiles" on public.marketer_profiles;
create policy "Admins read all marketer profiles" on public.marketer_profiles
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin') or
    public.has_role(auth.uid(), 'super_admin')
  );

-- Admins and super admins can update marketer profiles (approval, suspension).
drop policy if exists "Admins update marketer profiles" on public.marketer_profiles;
create policy "Admins update marketer profiles" on public.marketer_profiles
  for update to authenticated
  using (
    public.has_role(auth.uid(), 'admin') or
    public.has_role(auth.uid(), 'super_admin')
  );

-- Marketers can read their own territories.
drop policy if exists "Marketers read own territories" on public.marketer_territories;
create policy "Marketers read own territories" on public.marketer_territories
  for select to authenticated
  using (
    marketer_id in (select id from public.marketer_profiles where user_id = auth.uid())
  );

-- Service role has full access to all tables.
grant all on public.marketer_profiles to service_role;
grant all on public.marketer_territories to service_role;
grant all on public.commission_change_log to service_role;

-- 8. Grant usage on the marketer_id sequence.
grant usage on sequence public.marketer_id_seq to authenticated, service_role;

notify pgrst, 'reload schema';
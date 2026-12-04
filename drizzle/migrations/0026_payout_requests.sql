-- GoGuard Growth Partner Platform — Phase 3: payout requests and commission config.
-- Additive only.

-- 1. Payout requests table.
create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  marketer_id uuid not null references public.marketer_profiles(id) on delete cascade,
  amount_naira integer not null check (amount_naira > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'paid', 'rejected')),
  bank_name text,
  bank_account_number text,
  bank_account_name text,
  notes text,
  admin_notes text,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payout_requests_marketer_id_idx on public.payout_requests (marketer_id);
create index if not exists payout_requests_status_idx on public.payout_requests (status);

-- 2. RLS policies.
alter table public.payout_requests enable row level security;

-- Marketers can read their own payout requests.
drop policy if exists "Marketers read own payouts" on public.payout_requests;
create policy "Marketers read own payouts" on public.payout_requests
  for select to authenticated
  using (
    marketer_id in (select id from public.marketer_profiles where user_id = auth.uid())
  );

-- Marketers can insert their own payout requests.
drop policy if exists "Marketers request payouts" on public.payout_requests;
create policy "Marketers request payouts" on public.payout_requests
  for insert to authenticated
  with check (
    marketer_id in (select id from public.marketer_profiles where user_id = auth.uid())
  );

-- Admins can read all payout requests.
drop policy if exists "Admins read all payouts" on public.payout_requests;
create policy "Admins read all payouts" on public.payout_requests
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin') or
    public.has_role(auth.uid(), 'super_admin')
  );

-- Admins can update payout requests (approve/reject/mark paid).
drop policy if exists "Admins update payouts" on public.payout_requests;
create policy "Admins update payouts" on public.payout_requests
  for update to authenticated
  using (
    public.has_role(auth.uid(), 'admin') or
    public.has_role(auth.uid(), 'super_admin')
  );

grant all on public.payout_requests to service_role;

notify pgrst, 'reload schema';
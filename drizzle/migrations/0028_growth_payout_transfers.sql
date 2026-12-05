-- GoGuard Growth Partner Platform: Paystack transfer tracking on payout requests.
-- Additive only. Safe to run more than once.

alter table public.payout_requests
  add column if not exists transfer_recipient_code text,
  add column if not exists transfer_code text,
  add column if not exists transfer_reference text,
  add column if not exists transfer_status text,
  add column if not exists transfer_error text,
  add column if not exists transfer_attempted_at timestamptz;

create index if not exists payout_requests_transfer_reference_idx
  on public.payout_requests (transfer_reference);

notify pgrst, 'reload schema';

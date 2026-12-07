-- A public registration link must never return a contact value.
--
-- The token is shared widely, so the branch lookup now exposes only a boolean:
-- whether the school has an emergency line. The number itself stays encrypted
-- and is decrypted only by the signed-in admin flow that edits it, or when the
-- server sends a transactional email.
--
-- This also formalises the live definition that already stopped returning the
-- plaintext column, so the repository can rebuild this function from scratch.

-- The return type changes, so the old signature has to go first. This runs in
-- one transaction, so a public page never sees the gap.
drop function if exists public.get_registration_branch(text);

create or replace function public.get_registration_branch(_token text)
returns table (
  org_id uuid,
  org_name text,
  org_type public.org_type,
  branch_id uuid,
  branch_name text,
  branch_count integer,
  classes text[],
  transport boolean,
  has_emergency_phone boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.id,
    o.name,
    o.type,
    b.id,
    b.name,
    (select count(*)::int from public.branches x where x.org_id = o.id),
    o.classes,
    public.org_transport_active(o.id),
    (
      o.emergency_phone_enc is not null
      or nullif(btrim(o.emergency_phone), '') is not null
    )
  from public.branches b
  join public.organizations o on o.id = b.org_id
  where b.registration_token = _token
$$;

revoke all on function public.get_registration_branch(text) from public;
grant execute on function public.get_registration_branch(text) to anon, authenticated, service_role;

-- Rows written before encryption was introduced keep their value encrypted;
-- the plaintext copy has no reader and must not linger.
update public.organizations
set emergency_phone = null
where emergency_phone_enc is not null
  and emergency_phone is not null;

-- One-time repair for parent registration. Safe to run more than once.
--
-- Two things can make the registration form fail with "We couldn't save your
-- registration. Please try again." even though the app is correct:
--
--   1. members.parent_link_token was created UNIQUE. The app deliberately puts
--      the same link on every child in one family, so the second child (or a
--      second registration for the same parent) breaks that unique rule and the
--      whole form is rolled back. The link must be shareable, not unique.
--
--   2. The old plaintext contact columns are still NOT NULL on a database where
--      contact-encryption-1-add.sql did not complete. The app now writes only
--      the encrypted value, so a NOT NULL plaintext column rejects the row.
--
-- Nothing here loses data: it drops a constraint and relaxes two "required"
-- rules on columns the app no longer fills.

begin;

-- 1. A family link may be shared by siblings ------------------------------------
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

-- Lookups by link stay fast without the unique rule.
create index if not exists members_parent_link_token_idx
  on public.members (parent_link_token);

-- 2. Plaintext contact columns are optional now --------------------------------
alter table public.members alter column primary_email drop not null;
alter table public.members alter column primary_phone drop not null;
alter table public.guardians alter column email drop not null;
alter table public.guardians alter column phone drop not null;

commit;

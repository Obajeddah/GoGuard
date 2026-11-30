-- GoGuard: make the database agree with the app about the Pro plan.
--
-- The app renamed the multi-campus plan from `group` to `pro`, and it also keeps
-- a couple of GoGuard accounts paid for good. The database still looked only for
-- `group`, so a school that paid for Pro was refused when it tried to add a
-- second campus, and its buses were treated as if the school had no transport
-- plan at all.
--
-- This replaces one function so that:
--   * GoGuard's own accounts count as fully paid, with no end date;
--   * a paid `pro` school counts exactly like the old `group` school;
--   * every other plan keeps the date rules it already had.
--
-- Nothing else changes, no data is touched, and it is safe to run more than once.

create or replace function public.org_effective_plan(_org_id uuid)
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when lower(btrim(coalesce(o.admin_email, ''))) in ('goguard00@gmail.com', 'goguard@gmail.com')
      then 'group'
    when o.paid_until > now() then
      case when o.plan in ('pro', 'group') then 'group' else o.plan end
    when o.trial_ends_at > now() then 'trial'
    else 'none'
  end
  from public.organizations o
  where o.id = _org_id
$$;

revoke all on function public.org_effective_plan(uuid) from public, anon;
grant execute on function public.org_effective_plan(uuid) to authenticated, service_role;

-- Branches, buses and transport all read that one function, so they all start
-- accepting Pro at the same moment. Reminder of what they check:
--   * adding a second school needs an effective plan of 'group' (Pro);
--   * adding a bus needs 'standard' or 'group' (Standard or Pro);
--   * the bus allowance is 4 for Standard and 6 for Pro.

-- Pricing update: Basic, Standard and Pro, with one free month on Pro that
-- starts after the first payment. Safe to run more than once. Existing schools
-- keep their plan and their data: nothing here rewrites a school's plan, price
-- or dates.

begin;

-- 1. The multi-campus plan is now called Pro. The old id `group` stays allowed
--    so schools already on it are untouched and keep working.
alter table public.organizations drop constraint if exists organizations_plan_check;
alter table public.organizations
  add constraint organizations_plan_check
  check (plan in ('basic', 'standard', 'pro', 'group'));

alter table public.payments drop constraint if exists payments_plan_check;
alter table public.payments
  add constraint payments_plan_check
  check (plan in ('monthly', 'yearly', 'transport', 'session', 'basic', 'standard', 'pro', 'group'));

alter table public.signup_tickets drop constraint if exists signup_tickets_plan_check;
alter table public.signup_tickets
  add constraint signup_tickets_plan_check
  check (plan in ('basic', 'standard', 'pro', 'group'));

-- 2. A new school never starts with free time. Pro's free month comes with the
--    first payment, not at signup, so every plan starts when it is paid for.
create or replace function public.handle_new_org_admin()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_type public.org_type;
  v_domain text := lower(split_part(new.email, '@', 2));
  v_org uuid;
  v_phone text := nullif(left(trim(coalesce(v_meta->>'emergency_phone', '')), 30), '');
  v_plan text := 'basic';
  v_ticket_plan text;
  v_ticket uuid;
begin
  if v_meta->>'signup_kind' is distinct from 'org_admin' then
    return new;
  end if;
  begin
    v_ticket := (v_meta->>'signup_ticket')::uuid;
  exception when others then
    v_ticket := null;
  end;
  update public.signup_tickets set used_at = now()
  where id = v_ticket and lower(email) = lower(new.email) and used_at is null and created_at > now() - interval '30 minutes'
  returning id, plan into v_ticket, v_ticket_plan;
  if v_ticket is null then
    raise exception 'Sign-up check failed. Please complete the security check and try again.';
  end if;
  v_plan := coalesce(v_ticket_plan, 'basic');
  if v_plan = 'group' then v_plan := 'pro'; end if;
  if v_plan not in ('basic', 'standard', 'pro') then v_plan := 'basic'; end if;
  v_type := (v_meta->>'org_type')::public.org_type;
  if coalesce(trim(v_meta->>'org_name'), '') = '' then
    raise exception 'Organization name is required';
  end if;
  if v_type = 'school' and public.is_free_email_domain(v_domain) then
    raise exception 'Schools must sign up with an official school domain email';
  end if;
  insert into public.organizations (name, type, admin_email, email_domain, emergency_phone, plan, trial_ends_at)
  values (trim(v_meta->>'org_name'), v_type, new.email, v_domain, v_phone, v_plan, now())
  returning id into v_org;
  insert into public.profiles (id, org_id, full_name, email)
  values (new.id, v_org, coalesce(v_meta->>'full_name', ''), new.email);
  insert into public.user_roles (user_id, role) values (new.id, 'admin');
  return new;
end;
$$;
revoke execute on function public.handle_new_org_admin() from public, anon, authenticated;

-- 3. A successful Pro payment must be accepted, must switch the school to Pro,
--    and must bring one free month before the paid month it bought starts.
--    Everything else about settlement stays as it was.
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
 if p.plan in ('yearly', 'session') then months := 12; end if;
 if o.plan = target and o.paid_until > now() then
   -- Renewing an active subscription adds a month to what is already paid for.
   base := o.paid_until;
 else
   -- Any days already running on a trial are finished first, never thrown away.
   base := greatest(base, coalesce(o.trial_ends_at, base));
   -- Pro's first payment is followed by one free month before billing starts.
   if target = 'pro' then free_months := 1; end if;
 end if;
 until_at := (base at time zone 'UTC' + make_interval(months => months + free_months)) at time zone 'UTC';
 free_until := (base at time zone 'UTC' + make_interval(months => free_months)) at time zone 'UTC';
 update public.organizations
   set plan = target,
       paid_until = until_at,
       trial_ends_at = case when free_months > 0 then free_until else trial_ends_at end
 where id = o.id;
 update public.payments set status = 'success', paid_at = now() where id = p.id;
 return 'settled';
end; $$;
revoke all on function public.settle_paystack_payment(text, integer, text) from public, anon, authenticated;
grant execute on function public.settle_paystack_payment(text, integer, text) to service_role;

commit;

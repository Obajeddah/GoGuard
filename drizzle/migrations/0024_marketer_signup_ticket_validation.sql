-- GoGuard Growth Partner Platform — Phase 2.1: marketer signup ticket validation.
--
-- Adds a separate trigger (does NOT modify the existing handle_new_org_admin
-- trigger) that validates the signup ticket for marketer signups, preventing
-- captcha bypass by calling supabase.auth.signUp() directly.
--
-- Postgres does not allow adding an enum value inside a transaction block,
-- so this file is NOT wrapped in a transaction.

-- 1. Trigger function: validate signup ticket for marketer signups.
create or replace function public.validate_marketer_signup_ticket()
returns trigger
language plpgsql
security definer
as $$
declare
  v_meta jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  v_email text := lower(coalesce(NEW.email, ''));
  v_ticket uuid;
begin
  -- Only act on marketer signups.
  if v_meta->>'signup_kind' IS DISTINCT FROM 'marketer' then
    return NEW;
  end if;

  -- Parse the ticket UUID.
  begin
    v_ticket := (v_meta->>'signup_ticket')::uuid;
  exception when others then
    v_ticket := NULL;
  end;

  -- Validate the ticket: must exist, match email, be unused, and be fresh (30 min).
  update public.signup_tickets
  set used_at = now()
  where id = v_ticket
    and lower(email) = v_email
    and used_at is null
    and created_at > now() - interval '30 minutes'
  returning id into v_ticket;

  if v_ticket is null then
    raise exception 'Sign-up check failed. Please complete the security check and try again.';
  end if;

  return NEW;
end;
$$;

-- 2. Attach the trigger to auth.users.
drop trigger if exists validate_marketer_signup_ticket_trigger on auth.users;
create trigger validate_marketer_signup_ticket_trigger
  before insert on auth.users
  for each row
  execute function public.validate_marketer_signup_ticket();
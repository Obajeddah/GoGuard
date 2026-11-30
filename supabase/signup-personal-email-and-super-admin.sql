-- PRE-LAUNCH / TEMPORARY.
--
-- 1. Personal addresses on gmail.com and googlemail.com may register a school
--    for now. Every other free mailbox domain is still rejected.
-- 2. goguard00@gmail.com skips the school-domain rule entirely and is given the
--    super_admin role when the account is created.
--
-- Keep in sync with src/lib/email-domain.ts (TEMP_ALLOWED_PERSONAL_DOMAINS and
-- DOMAIN_CHECK_BYPASS_EMAILS). To go back to school-domain-only signup, delete
-- c_allowed_personal_domains from this function (or drop the two entries).

CREATE OR REPLACE FUNCTION public.handle_new_org_admin()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meta jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  v_email text := lower(coalesce(NEW.email, ''));
  v_type public.org_type;
  v_domain text := lower(split_part(coalesce(NEW.email, ''), '@', 2));
  v_org uuid;
  v_phone text := nullif(left(trim(coalesce(v_meta->>'emergency_phone', '')), 30), '');
  v_plan text := 'basic';
  v_ticket_plan text;
  v_ticket uuid;
  -- TEMPORARY pre-launch allowances.
  c_allowed_personal_domains text[] := ARRAY['gmail.com', 'googlemail.com'];
  c_platform_owner text := 'goguard00@gmail.com';
BEGIN
  IF v_meta->>'signup_kind' IS DISTINCT FROM 'org_admin' THEN
    RETURN NEW;
  END IF;
  BEGIN
    v_ticket := (v_meta->>'signup_ticket')::uuid;
  EXCEPTION WHEN others THEN
    v_ticket := NULL;
  END;
  UPDATE public.signup_tickets SET used_at = now()
  WHERE id = v_ticket AND lower(email) = v_email AND used_at IS NULL AND created_at > now() - interval '30 minutes'
  RETURNING id, plan INTO v_ticket, v_ticket_plan;
  IF v_ticket IS NULL THEN
    RAISE EXCEPTION 'Sign-up check failed. Please complete the security check and try again.';
  END IF;
  v_plan := coalesce(v_ticket_plan, 'basic');
  IF v_plan NOT IN ('basic', 'standard', 'group') THEN v_plan := 'basic'; END IF;
  v_type := (v_meta->>'org_type')::public.org_type;
  IF coalesce(trim(v_meta->>'org_name'), '') = '' THEN
    RAISE EXCEPTION 'Organization name is required';
  END IF;
  IF v_type = 'school'
     AND public.is_free_email_domain(v_domain)
     AND NOT (v_domain = ANY (c_allowed_personal_domains))
     AND v_email <> c_platform_owner THEN
    RAISE EXCEPTION 'Schools must sign up with an official school domain email';
  END IF;
  INSERT INTO public.organizations (name, type, admin_email, email_domain, emergency_phone, plan, trial_ends_at)
  VALUES (trim(v_meta->>'org_name'), v_type, NEW.email, v_domain, v_phone, v_plan,
    CASE WHEN v_plan = 'basic' THEN now() + interval '14 days' ELSE now() END)
  RETURNING id INTO v_org;
  INSERT INTO public.profiles (id, org_id, full_name, email)
  VALUES (NEW.id, v_org, coalesce(v_meta->>'full_name', ''), NEW.email);
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;
  IF v_email = c_platform_owner THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'super_admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_org_admin() FROM PUBLIC, anon, authenticated;

import { queryOptions, useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { billingState, isNoBusPro } from "@/lib/billing";
import { getOrgEmergencyLine } from "@/lib/org-contact.functions";
import type { OrgType } from "@/lib/org-terms";

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  is_main: boolean;
  registration_token: string;
  guard_invite_token: string;
}

export interface Me {
  userId: string;
  email: string;
  fullName: string;
  org: {
    id: string;
    name: string;
    type: OrgType;
    admin_email: string;
    /** The school's own domain: staff and bus sign-ins are made on it. */
    email_domain: string | null;
    emergency_phone: string | null;
    trial_ends_at: string;
    paid_until: string | null;
    plan: string;
    classes: string[];
  } | null;
  /** The user's own branch; null for headquarters accounts (all branches). */
  branchId: string | null;
  /** Branches this user can see (all of them for headquarters). */
  branches: Branch[];
  isAdmin: boolean;
  isGuard: boolean;
  /** A bus login. */
  isBus: boolean;
  /** GoGuard finance administrator (platform role, not a school role). */
  isSuperAdmin: boolean;
  /** Pro bought without school buses: no fleet tools on any of its accounts. */
  noBuses: boolean;
  /** Has a pending guard request waiting for the school's approval. */
  pendingRequest: { full_name: string; status: string } | null;
}

export const meQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: async (): Promise<Me | null> => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const [{ data: profile }, { data: roles }, { data: branches }, { data: request }, line, sub] =
      await Promise.all([
        supabase
          .from("profiles")
          .select(
            "full_name, branch_id, organization:organizations(id, name, type, admin_email, email_domain, emergency_phone, trial_ends_at, paid_until, plan, classes)",
          )
          .eq("id", user.id)
          .maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", user.id),
        supabase
          .from("branches")
          .select("id, name, address, is_main, registration_token, guard_invite_token")
          .order("is_main", { ascending: false })
          .order("name"),
        supabase
          .from("staff_requests")
          .select("full_name, status")
          .eq("user_id", user.id)
          .maybeSingle(),
        // The emergency line is decrypted server-side, for this school only.
        getOrgEmergencyLine().catch(() => null),
        // A Pro school can be bought without buses. The subscription row holds
        // that choice, and it keeps fleet tools off for all its administrators.
        supabase.from("org_subscriptions").select("plan,included_buses").maybeSingle(),
      ]);
    const org = (profile?.organization as Me["org"]) ?? null;
    if (org) org.emergency_phone = line;
    const noBuses = isNoBusPro(sub?.data ?? null);
    return {
      userId: user.id,
      email: user.email ?? "",
      fullName: profile?.full_name ?? "",
      org,
      branchId: profile?.branch_id ?? null,
      branches: (branches ?? []) as Branch[],
      isAdmin: !!roles?.some((r) => r.role === "admin"),
      isGuard: !!roles?.some((r) => r.role === "guard"),
      isBus: !!roles?.some((r) => r.role === "bus"),
      isSuperAdmin: !!roles?.some((r) => r.role === "super_admin"),
      noBuses,
      pendingRequest: request ?? null,
    };
  },
  staleTime: 60_000,
});

/** The permission flags `src/lib/access.ts` needs, read from the signed-in user. */
export function accessOf(me: Me | null | undefined) {
  const state = me?.org ? billingState(me.org, new Date(), { noBuses: me.noBuses }) : null;
  return {
    isAdmin: !!me?.isAdmin,
    isGuard: !!me?.isGuard,
    isBus: !!me?.isBus,
    isHq: !!me && me.branchId === null,
    transport: !!state?.transportActive,
    multiBranch: !!state?.multiCampus,
  };
}

export function useMe() {
  return useQuery(meQueryOptions);
}

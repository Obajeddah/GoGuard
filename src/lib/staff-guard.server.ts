// Server-only: load with `await import()` inside server function handlers.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { billingState, isNoBusPro } from "@/lib/billing";
import { schoolSignInDomain } from "@/lib/email-domain";

export interface AdminContext {
  orgId: string;
  orgName: string;
  /** The school's own domain: every staff and bus sign-in is made on it. */
  emailDomain: string;
  /** null = headquarters admin (every branch). */
  branchId: string | null;
  plan: ReturnType<typeof billingState>;
}

/**
 * Verifies the caller is an administrator who finished two-step sign-in, and
 * returns their school, branch and plan. Use before any privileged write.
 */
export async function requireAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  claims: unknown,
): Promise<AdminContext> {
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!isAdmin) throw new Error("Only your school's administrator can do this.");
  if ((claims as { aal?: string }).aal !== "aal2")
    throw new Error("Finish two-step sign-in first.");
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "org_id, branch_id, organization:organizations(name, plan, admin_email, email_domain, trial_ends_at, paid_until)",
    )
    .eq("id", userId)
    .maybeSingle();
  if (!profile?.org_id || !profile.organization)
    throw new Error("No school found for this account.");
  // A Pro bought without buses turns fleet tools off for every account of that
  // school, head office included, until it pays for a plan with buses.
  const { data: subscription } = await supabase
    .from("org_subscriptions")
    .select("plan,included_buses")
    .eq("org_id", profile.org_id)
    .maybeSingle();
  const noBuses = isNoBusPro(subscription);
  const organization = profile.organization as unknown as {
    name: string;
    plan: string;
    admin_email: string | null;
    email_domain: string | null;
    trial_ends_at: string;
    paid_until: string | null;
  };
  return {
    orgId: profile.org_id,
    orgName: organization.name ?? "",
    emailDomain: schoolSignInDomain(organization),
    branchId: profile.branch_id,
    plan: billingState(organization, new Date(), { noBuses }),
  };
}

/** The admin may manage this branch: HQ manages all branches of the school, branch admins only their own. */
export function assertBranch(admin: AdminContext, branch: { id: string; org_id: string } | null) {
  if (!branch || branch.org_id !== admin.orgId) throw new Error("Branch not found.");
  if (admin.branchId && admin.branchId !== branch.id)
    throw new Error("You can only manage your own branch.");
}

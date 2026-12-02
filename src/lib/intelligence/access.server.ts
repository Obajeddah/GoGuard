/**
 * Who may talk to Guard.
 *
 * GoGuard is sold to schools. Guard is for that school's administrators and
 * authorised office staff only. Gate (guard) accounts, bus logins, parents and
 * public visitors are refused here, on the server, before any provider call.
 * The interface also hides the launcher, but that is presentation only.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { GuardUnavailableError, loadSchoolAccess, loadSettings } from "./store.server";
import type { IntelligenceSettings } from "./types";

export type GuardAccess = {
  userId: string;
  email: string;
  orgId: string;
  orgName: string;
  branchId: string | null;
  isSuperAdmin: boolean;
  settings: IntelligenceSettings;
};

export type GuardDenied = {
  ok: false;
  status: number;
  code: string;
  message: string;
};

export type GuardAllowed = { ok: true; access: GuardAccess };

const DENY_ROLES: Record<string, string> = {
  guard:
    "Guard is for school administrators. Your gate account can scan passes, and your school office can ask GoGuard for help.",
  bus: "Guard is for school administrators. Your bus login is for trips and boarding, and your school office can ask GoGuard for help.",
};

export async function resolveGuardAccess(
  userId: string,
  email: string,
): Promise<GuardAllowed | GuardDenied> {
  let settings: IntelligenceSettings;
  try {
    settings = await loadSettings();
  } catch (error) {
    const message =
      error instanceof GuardUnavailableError
        ? error.message
        : "Guard is not available right now. Please try again shortly.";
    return { ok: false, status: 503, code: "not_configured", message };
  }

  if (!settings.enabled) {
    return {
      ok: false,
      status: 503,
      code: "disabled",
      message:
        "Guard is paused for maintenance. Your school can still use every other part of GoGuard.",
    };
  }

  // Two small reads, narrowed by hand: profiles holds the org, user_roles the role.
  const [profileResult, rolesResult] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("org_id,branch_id,full_name")
      .eq("id", userId)
      .maybeSingle(),
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
  ]);

  const profile = profileResult.data as unknown as {
    org_id: string | null;
    branch_id: string | null;
    full_name: string | null;
  } | null;
  const roles = ((rolesResult.data ?? []) as { role: string }[]).map((row) => row.role);

  if (!profile?.org_id) {
    return {
      ok: false,
      status: 403,
      code: "no_school",
      message:
        "This account isn't linked to a school yet. Ask your school administrator to add you.",
    };
  }

  const blocked = roles.find(
    (role) => role !== "admin" && role !== "super_admin" && DENY_ROLES[role],
  );
  if (blocked && !roles.includes("admin")) {
    return { ok: false, status: 403, code: "role", message: DENY_ROLES[blocked]! };
  }
  if (!roles.includes("admin") && !roles.includes("super_admin")) {
    return {
      ok: false,
      status: 403,
      code: "role",
      message: "Guard is for school administrators and authorised office staff.",
    };
  }

  const { data: orgRow, error: orgError } = await supabaseAdmin
    .from("organizations")
    .select("id,name")
    .eq("id", profile.org_id)
    .maybeSingle();
  if (orgError || !orgRow) {
    return {
      ok: false,
      status: 403,
      code: "no_school",
      message: "This account isn't linked to a school yet.",
    };
  }
  const org = orgRow as unknown as { id: string; name: string };

  const schoolAccess = await loadSchoolAccess(org.id);
  if (!schoolAccess.enabled) {
    return {
      ok: false,
      status: 403,
      code: "school_disabled",
      message:
        "Guard isn't switched on for this school. Email admin@goguard.ng and the GoGuard team will help.",
    };
  }

  return {
    ok: true,
    access: {
      userId,
      email,
      orgId: org.id,
      orgName: org.name,
      branchId: profile.branch_id ?? null,
      isSuperAdmin: roles.includes("super_admin"),
      settings,
    },
  };
}

/** Bearer-token authentication for the streaming route. */
export async function userFromBearer(
  request: Request,
): Promise<{ id: string; email: string } | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token || token.split(".").length !== 3) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user?.id) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Native fetch and server-to-server calls omit it.
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const pinField = z.string().regex(/^\d{4}$/, "Enter the 4-digit code");

/** True once this school has replaced the code generated for it at signup. */
function hasChangedCode(calendar: unknown): boolean {
  const settings = calendar as { security?: { edit_pin_changed_at?: unknown } } | null;
  const at = settings?.security?.edit_pin_changed_at;
  return typeof at === "string" && at.length > 0;
}

/**
 * The edit code screen. The code made for a new school is shown so the office
 * can save it. After the school changes it once, it is never shown again: the
 * only way forward is to enter the old code, which the server checks.
 */
export const getEditCode = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/staff-guard.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = await requireAdmin(context.supabase, context.userId, context.claims);
    if (admin.branchId) return { pin: null as string | null, everChanged: true };
    const [{ data: secret }, { data: org }] = await Promise.all([
      supabaseAdmin
        .from("org_secrets")
        .select("edit_pin")
        .eq("org_id", admin.orgId)
        .maybeSingle(),
      supabaseAdmin
        .from("organizations")
        .select("school_calendar")
        .eq("id", admin.orgId)
        .maybeSingle(),
    ]);
    const everChanged = hasChangedCode((org as { school_calendar?: unknown } | null)?.school_calendar);
    return { pin: everChanged ? null : (secret?.edit_pin ?? null), everChanged };
  });

/**
 * Changes the school's edit code. The old code is checked on the server, with
 * the same lockout as every other edit-code check, so it cannot be replaced by
 * someone who only has the browser open. The first successful change also marks
 * the code as the school's own, which hides it from then on.
 */
export const changeEditCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ current: pinField, pin: pinField }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/staff-guard.server");
    const { requireEditPin } = await import("@/lib/edit-pin.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = await requireAdmin(context.supabase, context.userId, context.claims);
    if (admin.branchId) throw new Error("Only headquarters can change the edit code.");
    if (data.current === data.pin)
      throw new Error("The new code must be different from the old one.");

    await requireEditPin(admin.orgId, data.current);

    const { error } = await supabaseAdmin
      .from("org_secrets")
      .update({ edit_pin: data.pin })
      .eq("org_id", admin.orgId);
    if (error) throw new Error("Couldn't save the new code. Please try again.");

    const { data: org } = await supabaseAdmin
      .from("organizations")
      .select("school_calendar")
      .eq("id", admin.orgId)
      .maybeSingle();
    const calendar =
      ((org as { school_calendar?: Record<string, unknown> } | null)?.school_calendar ?? {}) as Record<
        string,
        unknown
      >;
    const security = (calendar["security"] ?? {}) as Record<string, unknown>;
    const { error: markerError } = await supabaseAdmin
      .from("organizations")
      .update({
        school_calendar: {
          ...calendar,
          security: { ...security, edit_pin_changed_at: new Date().toISOString() },
        },
      } as never)
      .eq("id", admin.orgId);
    if (markerError)
      throw new Error(
        "The code changed, but we couldn't finish saving. Refresh the page to see the new state.",
      );
    return { ok: true };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const pinField = z.string().regex(/^\d{4}$/, "Enter your 4-digit edit code");

/**
 * Runs two settings writes for the signed-in administrator. Both go through
 * the server so a database policy message never reaches the screen: the school
 * sees either success or a sentence it can act on.
 */
async function adminTools(context: { supabase: any; userId: string; claims: unknown }) {
  const { requireAdmin, assertBranch } = await import("@/lib/staff-guard.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = await requireAdmin(context.supabase, context.userId, context.claims);
  return { admin, assertBranch, supabaseAdmin };
}

/**
 * The two parent app switches and the time the school day ends. Kept in the
 * settings block every school already has, so turning a call button off saves
 * and reaches the parent app straight away.
 */
export const saveParentAppSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        allowDriver: z.boolean(),
        allowAttendant: z.boolean(),
        closesAt: z.string().regex(/^\d{2}:\d{2}$/, "Enter the time the school closes"),
        cardPrice: z
          .number()
          .int("Enter a whole amount in naira")
          .min(0, "Enter an amount in naira")
          .max(5_000_000, "That amount is too high"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { admin, supabaseAdmin } = await adminTools(context);
    const { data: org, error } = await supabaseAdmin
      .from("organizations")
      .select("school_calendar")
      .eq("id", admin.orgId)
      .maybeSingle();
    if (error) throw new Error("Couldn't load your settings. Please try again.");
    const calendar =
      ((org as { school_calendar?: Record<string, unknown> } | null)?.school_calendar ??
        {}) as Record<string, unknown>;
    const { error: saveError } = await supabaseAdmin
      .from("organizations")
      .update({
        allow_parent_calls: data.allowDriver || data.allowAttendant,
        school_closes_at: `${data.closesAt}:00`,
        school_calendar: {
          ...calendar,
          parent_app: {
            allow_driver_calls: data.allowDriver,
            allow_attendant_calls: data.allowAttendant,
            // The price a parent agrees to when they ask for a physical card.
            // Zero means the school does not offer one yet.
            physical_card_price: data.cardPrice,
          },
        },
      } as never)
      .eq("id", admin.orgId);
    if (saveError) throw new Error("Couldn't save these settings. Please try again.");
    return { ok: true };
  });

/**
 * Renames the school, or the branch the administrator is looking at. A name is
 * printed on passes, gate emails and reports, so it asks for the school's
 * 4-digit edit code instead of waiting a year between changes.
 */
export const renameSchool = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2, "Enter the school's name").max(120),
        pin: pinField,
        branchId: z.string().uuid().nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { requireEditPin } = await import("@/lib/edit-pin.server");
    const { admin, assertBranch, supabaseAdmin } = await adminTools(context);
    await requireEditPin(admin.orgId, data.pin);

    if (data.branchId) {
      const { data: branch } = await supabaseAdmin
        .from("branches")
        .select("id, org_id")
        .eq("id", data.branchId)
        .maybeSingle();
      assertBranch(admin, branch);
      const { error } = await supabaseAdmin
        .from("branches")
        .update({ name: data.name })
        .eq("id", data.branchId);
      if (error) {
        if (/duplicate key|branches_org_name|unique/i.test(error.message))
          throw new Error("Another branch already has that name. Use a different one.");
        throw new Error("Couldn't save the new name. Please try again.");
      }
      return { ok: true, branch: true };
    }

    if (admin.branchId) throw new Error("Only headquarters can change the school's name.");
    const { error } = await supabaseAdmin
      .from("organizations")
      .update({ name: data.name })
      .eq("id", admin.orgId);
    if (error) throw new Error("Couldn't save the new name. Please try again.");
    return { ok: true, branch: false };
  });

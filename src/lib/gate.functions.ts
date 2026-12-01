import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  PASS_CARD_KIND,
  PASS_CARD_SCAN_KIND,
  parsePassCardMessage,
  PICKUP_PASS_KIND,
  parsePickupPassMessage,
  pickupPassProblem,
} from "./pickup-pass";

/**
 * A one-time pass looks like any other guardian pass, so a scan has to ask
 * whether this particular one is still usable. Runs on the server because the
 * pass details are not readable by a guard's own account.
 */
export const pickupPassProblemFor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ hash: z.string().min(10).max(200) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("org_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (!profile?.org_id) return { problem: "This pass can't be checked. Ask the office." };
    const { data: guardian } = await supabaseAdmin
      .from("guardians")
      .select("id, org_id")
      .eq("unique_qr_hash", data.hash.trim().toLowerCase())
      .maybeSingle();
    if (!guardian || guardian.org_id !== profile.org_id) return { problem: null };
    const { data: pass } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message")
      .eq("guardian_id", guardian.id)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    if (!pass) return { problem: null };
    return { problem: pickupPassProblem(parsePickupPassMessage(pass.message), new Date()) };
  });

/** Records a check-in / check-out for the guardian whose QR pass was scanned.
 * Runs as the signed-in guard (RLS: same organization, guard/admin role).
 */
export const recordGateAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        guardianId: z.string().uuid(),
        action: z.enum(["check_in", "check_out"]),
        /** Set when a scan made offline is sent later: keeps the real scan time and avoids double entries. */
        clientId: z.string().uuid().optional(),
        scannedAt: z.string().datetime().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: guardian } = await supabase
      .from("guardians")
      .select("id, member_id, org_id")
      .eq("id", data.guardianId)
      .maybeSingle();
    if (!guardian) throw new Error("This pass isn't registered with your organization.");

    // A one-time pass can expire, be cancelled or wait for the parent's
    // approval. Checked here as well as on the scanner's screen, so a crafted
    // request can never walk a child out on a spent pass.
    const { data: oneTime } = await supabaseAdmin
      .from("transport_notices")
      .select("id, message")
      .eq("guardian_id", guardian.id)
      .eq("kind", PICKUP_PASS_KIND)
      .maybeSingle();
    const passMeta = oneTime ? parsePickupPassMessage(oneTime.message) : null;
    if (oneTime) {
      const problem = pickupPassProblem(passMeta, new Date());
      if (problem) throw new Error(`${problem} Do not release the child.`);
    }

    const { data: log, error } = await supabase
      .from("gate_logs")
      .insert({
        org_id: guardian.org_id,
        member_id: guardian.member_id,
        guardian_id: guardian.id,
        scanned_by_guard_id: userId,
        action_type: data.action,
        ...(data.clientId ? { client_id: data.clientId } : {}),
        ...(data.scannedAt ? { timestamp: data.scannedAt } : {}),
      })
      .select("id, timestamp, action_type, member_name, verified_guardian_name")
      .single();
    if (error?.code === "23505" && data.clientId) {
      // Already sent (offline retry): return the stored entry.
      const { data: existing } = await supabase
        .from("gate_logs")
        .select("id, timestamp, action_type, member_name, verified_guardian_name")
        .eq("client_id", data.clientId)
        .maybeSingle();
      if (existing) return existing;
    }
    if (error || !log) throw new Error("Could not record this gate action. Please try again.");

    // A one-time pick-up pass is spent the moment the child leaves. Leaving it
    // usable would let the same code be shown again on another day.
    if (oneTime && passMeta && data.action === "check_out") {
      await supabaseAdmin
        .from("transport_notices")
        .update({ message: JSON.stringify({ ...passMeta, status: "used" }) })
        .eq("id", oneTime.id);
    }

    // A guardian who holds a printed card makes their gate entries with it, and
    // the record should say so: each one is written as a pass card entry next to
    // the scan, for the office, the parent's activity list and the reports.
    try {
      const { data: printedCard } = await supabaseAdmin
        .from("transport_notices")
        .select("id, message")
        .eq("org_id", guardian.org_id)
        .eq("member_id", guardian.member_id)
        .eq("guardian_id", guardian.id)
        .eq("kind", PASS_CARD_KIND)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (parsePassCardMessage(printedCard?.message)?.status === "printed") {
        await supabaseAdmin.from("transport_notices").insert({
          org_id: guardian.org_id,
          member_id: guardian.member_id,
          guardian_id: guardian.id,
          kind: PASS_CARD_SCAN_KIND,
          message: `Pass card: ${log.verified_guardian_name ?? "a guardian"} ${
            data.action === "check_in" ? "checked in" : "checked out"
          } ${log.member_name ?? "a pupil"} at the gate.`,
          emailed_at: new Date().toISOString(),
        });
      }
    } catch {
      // A missing note never blocks a scan that is already saved.
    }

    // Parents are told the moment the scan happens. The scan itself has already
    // been saved, so a mail problem never blocks the gate.
    try {
      const { sendGateEmailNow } = await import("@/lib/instant-email.server");
      await sendGateEmailNow(log.id, process.env["URL"] ?? "https://goguard.ng");
    } catch (mailError) {
      const { redactValue } = await import("@/lib/redact");
      console.error("[gate] instant email failed", redactValue(mailError));
    }

    return log;
  });

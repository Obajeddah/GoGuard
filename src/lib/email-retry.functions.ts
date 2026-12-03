import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Retry anything that still needs to reach a parent.
 *
 * This deployment has no scheduled job, so an email that failed once (a mail
 * provider hiccup, a scan recorded while the network dropped) would otherwise
 * never be tried again. Every parent-app refresh calls this: it picks up the
 * recent unsent notices and scans and sends them. It only ever mails the
 * parents already stored on the record, so it cannot be used to send anything
 * anywhere else.
 */
export const drainParentEmails = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ limit: z.number().int().min(1).max(20).optional() })
      .optional()
      .parse(input ?? {}) ?? {},
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { emailConfigured } = await import("./email.server");
    if (!emailConfigured()) return { sent: 0, checked: 0 };

    const limit = data.limit ?? 10;
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    // A scan that never mailed is worth catching up on for a week, not a day:
    // a family that was away should still hear what happened while the app was
    // closed.
    const scanSince = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    const siteUrl = process.env["URL"] ?? "https://goguard.ng";
    let sent = 0;
    let checked = 0;

    const { data: notices } = await supabaseAdmin
      .from("transport_notices")
      .select("id, org_id, member_id, guardian_id, kind, message")
      .is("emailed_at", null)
      .in("kind", ["pupil_boarded", "pupil_dropped_off"])
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (notices?.length) {
      const { deliverRideNotice } = await import("./bus-email.server");
      for (const notice of notices) {
        checked++;
        sent += await deliverRideNotice(notice);
      }
    }

    // Gate scans are emailed the moment they happen. If that send failed, the
    // record still has no emailed_at, and this is the only second chance it
    // gets. The same daily ceiling applies.
    const { data: scans } = await supabaseAdmin
      .from("gate_logs")
      .select("id")
      .is("emailed_at", null)
      .gte("timestamp", scanSince)
      .order("timestamp", { ascending: true })
      .limit(limit);

    if (scans?.length) {
      const { sendGateEmailNow } = await import("./instant-email.server");
      for (const scan of scans) {
        checked++;
        try {
          const result = await sendGateEmailNow(scan.id, siteUrl);
          sent += result.sent;
        } catch (error) {
          const { redactValue } = await import("./redact");
          console.error("[email-retry] gate scan failed", redactValue(error));
        }
      }
    }

    return { sent, checked };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailConfigured, sendEmail } from "@/lib/email.server";
import { marketerDb } from "@/lib/marketer.functions";
import { PARTNER_SUPPORT_EMAIL } from "@/lib/partner-support";

/**
 * Deactivates a partner's own account. The auth login can't be deleted
 * outright: it cascades from marketer_profiles into commissions, payouts and
 * wallet history, so the profile is marked terminated instead. The dashboard
 * blocks a terminated partner, and support can reactivate the account.
 */
export const closeMyPartnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reason: z.string().trim().max(500).optional() }).parse(input ?? {}),
  )
  .handler(async ({ context, data }) => {
    const db = marketerDb();
    const now = new Date().toISOString();
    const { error } = await db
      .from("marketer_profiles")
      .update({
        status: "terminated",
        terminated_at: now,
        termination_reason: data.reason?.trim() || "Self-requested account deactivation",
        updated_at: now,
      })
      .eq("user_id", context.userId);
    if (error) throw new Error("Could not deactivate your account just now. Please try again.");
    return { ok: true as const };
  });

/** Sends a partner support message to the GoGuard inbox. */
export const sendPartnerSupportRequest = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().max(120).optional().or(z.literal("")),
        email: z.string().trim().email("Enter the email we should reply to.").max(255),
        message: z
          .string()
          .trim()
          .min(10, "Tell us a little more so we can help.")
          .max(2000, "Please keep your message under 2000 characters."),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    if (!emailConfigured()) {
      return {
        ok: false as const,
        error: "Support email is not switched on yet. Please email goguard00@gmail.com directly.",
      };
    }
    const lines = [
      `Email: ${data.email}`,
      data.name ? `Name: ${data.name}` : null,
      "",
      data.message,
    ].filter((line): line is string => line !== null);
    const text = lines.join("\n");
    const html = `<pre style="font-family:inherit;white-space:pre-wrap">${text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")}</pre>`;

    try {
      await sendEmail({
        to: PARTNER_SUPPORT_EMAIL,
        subject: `Partner support request from ${data.email}`,
        text,
        html,
        fromName: data.name || "GoGuard Partner",
        replyTo: data.email,
      });
      return { ok: true as const };
    } catch (error) {
      console.error(
        "[partner-support] could not send request",
        error instanceof Error ? error.message : error,
      );
      return {
        ok: false as const,
        error: "We could not send your message just now. Please email goguard00@gmail.com directly.",
      };
    }
  });

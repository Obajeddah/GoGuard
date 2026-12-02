// Server-only: support ticket creation and notification through Resend.
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { emailFooter, emailDetails, emailLayout, emailParagraph } from "@/lib/email-template";
import { emailConfigured, sendEmail } from "@/lib/email.server";
import type { GuardAccess } from "./access.server";
import type { GuardTicket, GuardTicketInput } from "./types";

/** The newer Intelligence tables are not in the generated types yet. */
function db(): SupabaseClient {
  return supabaseAdmin as unknown as SupabaseClient;
}

function reference(): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(
    now.getUTCDate(),
  ).padStart(2, "0")}`;
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `GX-${stamp}-${random}`;
}

function siteUrl(): string {
  return (process.env["URL"] || "https://goguard.ng").replace(/\/$/, "");
}

type CreatedTicket = { id: string; reference: string; created_at: string; status: string };

export async function createSupportTicket(
  access: GuardAccess,
  input: GuardTicketInput,
): Promise<GuardTicket> {
  let created: CreatedTicket | null = null;
  let lastCode = "unknown";

  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const result = await db()
      .from("intelligence_tickets")
      .insert({
        reference: reference(),
        org_id: access.orgId,
        branch_id: access.branchId,
        user_id: access.userId,
        contact_email: access.email || access.settings.supportEmail,
        category: input.category.slice(0, 60),
        summary: input.summary.slice(0, 4000),
        priority: input.priority,
      })
      .select("id,reference,created_at,status")
      .single();
    if (result.error) lastCode = result.error.code ?? "unknown";
    else created = result.data as unknown as CreatedTicket;
  }

  if (!created) {
    console.error("[intelligence] ticket insert failed", lastCode);
    throw new Error("Guard couldn't create that ticket. Please email admin@goguard.ng.");
  }
  const ticket: CreatedTicket = created;

  if (!emailConfigured()) {
    await db()
      .from("intelligence_tickets")
      .update({ email_error: "Email is not configured." })
      .eq("id", ticket.id);
    return {
      reference: ticket.reference,
      createdAt: ticket.created_at,
      status: ticket.status,
    };
  }

  const body = [
    emailParagraph("A school administrator created a support ticket from Guard."),
    emailDetails([
      ["School", access.orgName],
      ["Branch", access.branchId ? "Branch account" : "Main school"],
      ["Contact", access.email],
      ["Category", input.category],
      ["Priority", input.priority],
      ["Reference", ticket.reference],
    ]),
    emailParagraph(input.summary),
    emailParagraph(
      "Reply to the contact above. The ticket is also listed in the Intelligence dashboard.",
    ),
  ].join("");

  // A subject may not carry line breaks, whatever the form field contained.
  const subjectLine = (value: string) => value.replace(/[\r\n]+/g, " ").slice(0, 160);

  try {
    await sendEmail({
      to: access.settings.supportEmail,
      subject: subjectLine(
        `[Guard ${input.priority}] ${access.orgName}: ${input.category} (${ticket.reference})`,
      ),
      text: [
        `School: ${access.orgName}`,
        `Contact: ${access.email}`,
        `Category: ${input.category}`,
        `Priority: ${input.priority}`,
        `Reference: ${ticket.reference}`,
        "",
        input.summary,
      ].join("\n"),
      html: emailLayout({
        orgName: access.orgName,
        label: "Guard support ticket",
        preheader: `${input.category} from ${access.orgName}`,
        heading: "A school needs help",
        intro: `Created from GoGuard Intelligence by ${access.email}.`,
        body,
        footerNote: emailFooter(access.orgName),
        siteUrl: siteUrl(),
      }),
    });
    await db()
      .from("intelligence_tickets")
      .update({ emailed_at: new Date().toISOString() })
      .eq("id", ticket.id);
  } catch (error) {
    // The ticket still exists and the admin still gets the reference. Record
    // the delivery problem for the dashboard instead of losing the ticket.
    const message = error instanceof Error ? error.message.slice(0, 300) : "send failed";
    await db().from("intelligence_tickets").update({ email_error: message }).eq("id", ticket.id);
  }

  return {
    reference: ticket.reference,
    createdAt: ticket.created_at,
    status: ticket.status,
  };
}

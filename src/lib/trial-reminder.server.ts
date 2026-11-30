// Server-only: one reminder to the school office a few days before the Pro free
// month ends. Nothing is charged automatically, so this email is the nudge.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { formatNaira, isCompedAccount, PLANS, quote, planOf } from "./billing";
import { emailIndex } from "./contact-crypto.server";
import { emailConfigured, sendEmail } from "./email.server";
import { emailLayout, emailParagraph } from "./email-template";
import { redactValue } from "./redact";

const DAY = 86_400_000;
/** How many days before the end the school hears from us. */
export const REMINDER_DAYS = 3;

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });

/**
 * Emails every school whose Pro trial ends within the next few days. Each
 * school is reminded once: the delivery is recorded against the organisation,
 * the same way gate emails are deduplicated.
 */
export async function sendTrialReminders(siteUrl: string): Promise<{ sent: number }> {
  if (!emailConfigured()) return { sent: 0 };

  const now = new Date();
  const soon = new Date(now.getTime() + REMINDER_DAYS * DAY).toISOString();
  const { data: orgs, error } = await supabaseAdmin
    .from("organizations")
    .select("id, name, admin_email, plan, trial_ends_at, paid_until")
    .gt("trial_ends_at", now.toISOString())
    .lte("trial_ends_at", soon)
    .limit(50);
  if (error) {
    console.error("[trial] reminder query failed", redactValue(error));
    return { sent: 0 };
  }

  let sent = 0;
  for (const org of orgs ?? []) {
    // A school that has already paid does not need reminding.
    if (org.paid_until && new Date(org.paid_until) > now) continue;
    if (!org.admin_email) continue;
    // Comped accounts never expire, so there is nothing to warn them about.
    if (isCompedAccount(org.admin_email)) continue;
    const plan = planOf(org.plan);
    if (!PLANS[plan].trial) continue;

    const hash = emailIndex(org.admin_email);
    if (!hash) continue;
    const { data: already } = await supabaseAdmin
      .from("email_deliveries")
      .select("email")
      .eq("source_table", "organizations")
      .eq("source_id", org.id)
      .eq("email", hash)
      .maybeSingle();
    if (already) continue;

    const daysLeft = Math.max(
      1,
      Math.ceil((new Date(org.trial_ends_at).getTime() - now.getTime()) / DAY),
    );
    const subject = `Your free GoGuard Pro month ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
    const body = [
      emailParagraph(
        `${org.name}'s free Pro month ends on ${dateOf(org.trial_ends_at)}. Nothing is charged automatically, so there is no surprise bill.`,
      ),
      emailParagraph(
        `To keep Pro after that, pay for one month from Settings. Your bill is worked out from your schools and buses and shown before you pay: ${formatNaira(quote("pro").totalNaira)} a month for two schools and ${quote("pro").includedBuses} buses, the smallest a Pro school can be. Everything you have set up stays as it is.`,
      ),
      emailParagraph(
        "When the free month ends before payment, the gate keeps scanning and your records stay safe. Parent emails and phone alerts, bus management and extra schools pause until the plan is paid.",
      ),
      emailParagraph(
        `You can also move to Basic (${formatNaira(PLANS.basic.amountNaira)} a month, one school, no buses) or Standard (${formatNaira(PLANS.standard.amountNaira)} a month with three buses).`,
      ),
    ].join("");

    try {
      await sendEmail({
        to: org.admin_email,
        subject,
        text: `${org.name}'s free GoGuard Pro month ends on ${dateOf(org.trial_ends_at)} (${daysLeft} ${daysLeft === 1 ? "day" : "days"} left). Nothing is charged automatically. Pay from Settings to keep Pro: ${siteUrl.replace(/\/$/, "")}/settings`,
        html: emailLayout({
          orgName: org.name,
          preheader: `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left on your free GoGuard Pro month`,
          label: "Free month ending",
          heading: subject,
          body,
          siteUrl,
        }),
      });
    } catch (sendError) {
      console.error("[trial] reminder failed", redactValue(sendError));
      continue;
    }

    await supabaseAdmin.from("email_deliveries").insert({
      source_table: "organizations",
      source_id: org.id,
      email: hash,
    });
    sent++;
  }
  return { sent };
}

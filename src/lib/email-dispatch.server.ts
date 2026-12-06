// Server-only drain for the notification outboxes. Called by the authenticated
// cron route; billing is re-checked on every run so lapsed schools stop sending.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { billingState } from "./billing";
import { mapWithConcurrency } from "./concurrency";
import { emailConfigured, sendEmail, type OutgoingEmail } from "./email.server";
import { emailLayout, emailFooter } from "./email-template";
import { gateEmail } from "./gate-email";
import {
  busRideRecipients,
  gateRecipients,
  type RecipientGuardian,
} from "./notification-recipients";
import { rideEmail, rideEmailHtml } from "./ride-email";
import { redactValue } from "./redact";
import {
  decryptGuardianRow,
  decryptMemberRow,
  decryptOrgRow,
  emailIndex,
} from "./contact-crypto.server";

const BATCH = 20;
const now = () => new Date().toISOString();

const RIDE_NOTICE_KINDS = ["pupil_boarded", "pupil_dropped_off"] as const;
// Only notices the school office actually acts on. Pupil ride notices go to
// families, pick-up warnings are for families, and "the bus is here" taps are
// for that one household -- the office must not get an email per child.
const ADMIN_NOTICE_KINDS = [
  "crew_change",
  "driver_emergency",
  "driver_logout",
  "driver_tamper",
  "driver_offline",
] as const;
// `transport_notices` also stores inbox-only rows (school notes, parent
// messages, absences). They are marked handled when written, but old rows can
// still be null; filtering here keeps them from filling the batch and starving
// the ride and office notices behind them.
const DELIVERABLE_NOTICE_KINDS = [...RIDE_NOTICE_KINDS, ...ADMIN_NOTICE_KINDS];

/** Notice kinds the email sender actually mails; inbox-only rows are excluded. */
export const deliverableNoticeKinds = DELIVERABLE_NOTICE_KINDS;

type OrgRow = {
  id: string;
  name: string;
  admin_email: string;
  emergency_phone: string | null;
  plan: string;
  trial_ends_at: string;
  paid_until: string | null;
};
type MemberRow = {
  id: string;
  full_name: string;
  primary_email: string | null;
  primary_email_enc?: string | null;
  parent_or_owner_name: string | null;
  bus_track_token: string;
};
type GuardianRow = {
  id: string;
  member_id: string;
  name: string;
  email: string | null;
  email_enc?: string | null;
  receive_general_notifications: boolean;
};

async function loadOrgs(ids: string[]): Promise<Map<string, OrgRow>> {
  if (!ids.length) return new Map();
  const { data } = await supabaseAdmin
    .from("organizations")
    .select(
      "id, name, admin_email, emergency_phone, emergency_phone_enc, plan, trial_ends_at, paid_until",
    )
    .in("id", ids);
  return new Map((data ?? []).map((o) => [o.id, decryptOrgRow(o) as OrgRow]));
}

async function loadMembers(ids: string[]): Promise<Map<string, MemberRow>> {
  if (!ids.length) return new Map();
  const { data } = await supabaseAdmin
    .from("members")
    .select(
      "id, full_name, primary_email, primary_email_enc, parent_or_owner_name, bus_track_token",
    )
    .in("id", ids);
  return new Map((data ?? []).map((m) => [m.id, decryptMemberRow(m) as MemberRow]));
}

async function loadGuardians(memberIds: string[]): Promise<Map<string, GuardianRow[]>> {
  if (!memberIds.length) return new Map();
  const { data } = await supabaseAdmin
    .from("guardians")
    .select("id, member_id, name, email, email_enc, receive_general_notifications")
    .in("member_id", memberIds);
  const out = new Map<string, GuardianRow[]>();
  for (const g of ((data ?? []) as GuardianRow[]).map(decryptGuardianRow)) {
    const list = out.get(g.member_id) ?? [];
    list.push(g);
    out.set(g.member_id, list);
  }
  return out;
}

async function deliveredTo(sourceTable: string, sourceId: string): Promise<Set<string>> {
  const { data } = await supabaseAdmin
    .from("email_deliveries")
    .select("email")
    .eq("source_table", sourceTable)
    .eq("source_id", sourceId);
  return new Set((data ?? []).map((row) => row.email.toLowerCase()));
}

async function recordDelivery(sourceTable: string, sourceId: string, emails: string[]) {
  const hashes = emails
    .map((email) => emailIndex(email))
    .filter((hash): hash is string => !!hash)
    .map((email) => ({ source_table: sourceTable, source_id: sourceId, email }));
  if (!hashes.length) return;
  await supabaseAdmin
    .from("email_deliveries")
    .upsert(hashes, { onConflict: "source_table,source_id,email" });
}

async function deliver(
  sourceTable: string,
  sourceId: string,
  messages: OutgoingEmail[],
  pending: Set<string>,
): Promise<boolean> {
  // A few sends in flight at once, but never one per recipient at unbounded
  // scale. A failure in one recipient does not stop the others.
  const seen = new Set<string>();
  const outcomes = await mapWithConcurrency(messages, 3, async (message) => {
    const key = emailIndex(message.to);
    if (key) {
      if (pending.has(key) || seen.has(key)) return true;
      seen.add(key);
    }
    try {
      await sendEmail(message);
      // Record each success at once. If another recipient fails, the retry
      // skips the people who already received it instead of mailing them the
      // same notice twice.
      if (key) {
        await recordDelivery(sourceTable, sourceId, [message.to]);
        pending.add(key);
      }
      return true;
    } catch (error) {
      console.error(`[email] ${sourceTable}/${sourceId} failed`, redactValue(error));
      return false;
    }
  });
  return outcomes.every(Boolean);
}

/**
 * Claim a source row before sending. `emailed_at` doubles as the claim marker,
 * so two cron workers (or a cron and the inline sender) cannot both mail it.
 */
async function claimRow(table: "gate_logs" | "bus_emergencies", id: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from(table)
    .update({ emailed_at: now() })
    .eq("id", id)
    .is("emailed_at", null)
    .select("id");
  return !!data?.length;
}

async function releaseRow(table: "gate_logs" | "bus_emergencies", id: string): Promise<void> {
  await supabaseAdmin.from(table).update({ emailed_at: null }).eq("id", id);
}

const asRecipients = (rows: GuardianRow[]): RecipientGuardian[] =>
  rows.map((g) => ({
    id: g.id,
    name: g.name,
    email: g.email,
    receive_general_notifications: g.receive_general_notifications,
  }));

export async function sendPendingEmails(
  siteUrl: string,
): Promise<{ sent: number; skipped: number }> {
  if (!emailConfigured()) return { sent: 0, skipped: 0 };

  const { data: logs } = await supabaseAdmin
    .from("gate_logs")
    .select(
      "id, org_id, member_id, guardian_id, action_type, member_name, verified_guardian_name, timestamp",
    )
    .is("emailed_at", null)
    .order("timestamp", { ascending: true })
    .limit(BATCH);
  const { data: notices } = await supabaseAdmin
    .from("transport_notices")
    .select("id, org_id, member_id, guardian_id, kind, message, created_at")
    .is("emailed_at", null)
    .in("kind", DELIVERABLE_NOTICE_KINDS)
    .order("created_at", { ascending: true })
    .limit(BATCH);
  const { data: emergencies } = await supabaseAdmin
    .from("bus_emergencies")
    .select("id, org_id, bus_id, created_at")
    .is("emailed_at", null)
    .order("created_at", { ascending: true })
    .limit(BATCH);

  const gateLogs = logs ?? [];
  const rideKinds = new Set<string>(RIDE_NOTICE_KINDS);
  const adminKinds = new Set<string>(ADMIN_NOTICE_KINDS);
  const rideNotices = (notices ?? []).filter(
    (n) => n.member_id && rideKinds.has(n.kind),
  );
  const adminNotices = (notices ?? []).filter((n) => adminKinds.has(n.kind));
  const alerts = emergencies ?? [];

  const orgs = await loadOrgs([
    ...new Set([...gateLogs, ...(notices ?? []), ...alerts].map((row) => row.org_id)),
  ]);
  const members = await loadMembers([
    ...new Set([...gateLogs.map((l) => l.member_id), ...rideNotices.map((n) => n.member_id!)]),
  ]);
  const guardians = await loadGuardians([
    ...new Set([...gateLogs.map((l) => l.member_id), ...rideNotices.map((n) => n.member_id!)]),
  ]);

  let sent = 0;
  let skipped = 0;
  const allowed = (orgId: string) => {
    const org = orgs.get(orgId);
    return !!org && billingState(org).canSendEmails;
  };

  for (const log of gateLogs) {
    if (!allowed(log.org_id)) {
      skipped++;
      continue;
    }
    const org = orgs.get(log.org_id)!;
    const member = members.get(log.member_id);
    const list = guardians.get(log.member_id) ?? [];
    const recipients = gateRecipients({
      parentEmail: member?.primary_email,
      parentName: member?.parent_or_owner_name ?? null,
      actingGuardianId: log.guardian_id,
      guardians: asRecipients(list),
    });
    if (!(await claimRow("gate_logs", log.id))) continue;
    const pending = await deliveredTo("gate_logs", log.id);
    const messages = recipients.map((recipient) => ({
      to: recipient.email,
      ...gateEmail({
        action: log.action_type === "check_in" ? "check_in" : "check_out",
        memberName: log.member_name || member?.full_name || "your child",
        guardianName: log.verified_guardian_name || "a guardian",
        orgName: org.name,
        emergencyPhone: org.emergency_phone,
        siteUrl,
        recipient,
      }),
    }));
    if (!(await deliver("gate_logs", log.id, messages, pending))) {
      await releaseRow("gate_logs", log.id);
      continue;
    }
    sent++;
  }

  for (const notice of rideNotices) {
    if (!allowed(notice.org_id)) {
      skipped++;
      continue;
    }
    const org = orgs.get(notice.org_id)!;
    const member = members.get(notice.member_id!)!;
    const list = guardians.get(notice.member_id!) ?? [];
    const recipients = busRideRecipients({
      parentEmail: member.primary_email,
      parentName: member.parent_or_owner_name ?? null,
      handoverGuardianId: notice.guardian_id,
      guardians: asRecipients(list),
    });
    const content = rideEmail({
      kind: notice.kind as "pupil_boarded" | "pupil_dropped_off",
      message: notice.message,
      childName: member.full_name,
      orgName: org.name,
      emergencyPhone: org.emergency_phone,
      trackToken: member.bus_track_token,
      siteUrl,
    });
    const pending = await deliveredTo("transport_notices", notice.id);
    // Same guard as the immediate sender: one notice is mailed once, no matter
    // which of the two paths reaches it first.
    const { claimNotice, releaseNotice } = await import("./bus-email.server");
    if (!(await claimNotice(notice.id))) continue;
    const messages = recipients.map((recipient) => ({
      to: recipient.email,
      subject: content.subject,
      text: [content.message, ...content.links.map((l) => `${l.label}: ${l.href}`)].join("\n\n"),
      html: rideEmailHtml(content, { orgName: org.name, siteUrl }),
    }));
    if (!(await deliver("transport_notices", notice.id, messages, pending))) {
      await releaseNotice(notice.id);
      continue;
    }
    // `claimNotice` already wrote emailed_at; nothing more to mark.
    sent++;
  }

  for (const notice of adminNotices) {
    if (!allowed(notice.org_id)) {
      skipped++;
      continue;
    }
    const org = orgs.get(notice.org_id)!;
    const { claimNotice, releaseNotice } = await import("./bus-email.server");
    if (!(await claimNotice(notice.id))) continue;
    const pending = await deliveredTo("transport_notices", notice.id);
    const messages = [
      {
        to: org.admin_email,
        subject: `Bus alert: ${org.name}`,
        text: notice.message,
        html: emailLayout({
          orgName: org.name,
          label: "Bus alert",
          preheader: notice.message,
          heading: "A bus needs your attention",
          intro: notice.message,
          body: `<p style="margin:0;font:400 14px/21px Helvetica,Arial,sans-serif;color:#1f3733;">Open GoGuard to see the bus, the driver and the last location we have for it.</p>`,
          footerNote: emailFooter(org.name),
          siteUrl,
        }),
      },
    ];
    if (!(await deliver("transport_notices", notice.id, messages, pending))) {
      await releaseNotice(notice.id);
      continue;
    }
    sent++;
  }

  for (const alert of alerts) {
    if (!allowed(alert.org_id)) {
      skipped++;
      continue;
    }
    const org = orgs.get(alert.org_id)!;
    if (!(await claimRow("bus_emergencies", alert.id))) continue;
    const pending = await deliveredTo("bus_emergencies", alert.id);
    const messages = [
      {
        to: org.admin_email,
        subject: `Bus emergency: ${org.name}`,
        text: `An emergency was reported on bus ${alert.bus_id}. Open GoGuard for details.`,
        html: emailLayout({
          orgName: org.name,
          label: "Bus emergency",
          preheader: `Emergency reported on bus ${alert.bus_id}.`,
          heading: "Bus emergency reported",
          intro: `An emergency was reported on bus ${alert.bus_id}. Open GoGuard for details.`,
          body: "",
          footerNote: emailFooter(org.name),
          siteUrl,
        }),
      },
    ];
    if (!(await deliver("bus_emergencies", alert.id, messages, pending))) {
      await releaseRow("bus_emergencies", alert.id);
      continue;
    }
    sent++;
  }

  return { sent, skipped };
}

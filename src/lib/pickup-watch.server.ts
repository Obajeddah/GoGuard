// Server-only: the "your child is still at school" watch.
//
// Two warnings only, one hour after closing, then two hours after closing.
// Nothing is sent unless the school's own record still shows the child inside
// (their last gate action today is a check-in), so a picked-up child never
// produces a false alarm. Children who ride the school bus are left out
// completely: the school's bus run already returns them home, so a pick-up
// warning would be wrong. Each warning is recorded once per child per day, so
// refreshing a screen cannot send it twice.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { schoolDate } from "./attendance";
import { redactValue } from "./redact";
import { decryptMemberRow, decryptOrgRow } from "./contact-crypto.server";

const CLOSE_DEFAULT = "15:00";
const MAX_CHILDREN = 40;

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

export interface PickupWatchResult {
  sent: number;
  stage: 1 | 2 | 0;
}

/** Runs the watch for one school, optionally for a few children (one family). */
export async function runPickupWatch(
  orgId: string,
  memberIds?: string[],
): Promise<PickupWatchResult> {
  const { data: rawOrg } = await supabaseAdmin
    .from("organizations")
    .select("*")
    .eq("id", orgId)
    .maybeSingle();
  if (!rawOrg) return { sent: 0, stage: 0 };
  const org = decryptOrgRow(
    rawOrg as unknown as {
      id: string;
      name: string;
      emergency_phone: string | null;
      emergency_phone_enc?: string | null;
      school_closes_at?: string | null;
    },
  );

  const closesAt = (org.school_closes_at ?? CLOSE_DEFAULT).slice(0, 5);
  const today = schoolDate(new Date());
  const closing = new Date(`${today}T${closesAt}:00+01:00`).getTime();
  const now = Date.now();
  const firstAt = closing + 60 * 60_000;
  const secondAt = closing + 120 * 60_000;
  if (now < firstAt) return { sent: 0, stage: 0 };

  // If this is the first check of the day and it is already past the hour, the
  // one-hour warning is the accurate one; the half-hour text would be stale.
  const stage: 1 | 2 = now >= secondAt ? 2 : 1;
  const kind = stage === 2 ? "pickup_60" : "pickup_30";

  const startIso = `${today}T00:00:00+01:00`;
  let logQuery = supabaseAdmin
    .from("gate_logs")
    .select("member_id, action_type, timestamp")
    .eq("org_id", orgId)
    .gte("timestamp", startIso)
    .order("timestamp", { ascending: false })
    .limit(4000);
  if (memberIds?.length) logQuery = logQuery.in("member_id", memberIds);
  const { data: logs } = await logQuery;

  // Latest action per child: still inside only when it is a check-in.
  const inside = new Set<string>();
  const seen = new Set<string>();
  for (const log of logs ?? []) {
    if (seen.has(log.member_id)) continue;
    seen.add(log.member_id);
    if (log.action_type === "check_in") inside.add(log.member_id);
  }
  if (!inside.size) return { sent: 0, stage };

  // Children handed to a guardian by the bus are not at school any more.
  const { data: busLogs } = await supabaseAdmin
    .from("pupil_bus_logs")
    .select("member_id, status, timestamp")
    .eq("org_id", orgId)
    .gte("timestamp", startIso)
    .eq("status", "dropped_off");
  for (const log of busLogs ?? []) inside.delete(log.member_id);

  if (!inside.size) return { sent: 0, stage };
  const ids = [...inside].slice(0, MAX_CHILDREN);

  const [{ data: memberRows }, { data: doneToday }] = await Promise.all([
    supabaseAdmin
      .from("members")
      .select(
        "id, full_name, identifier_code, uses_bus, primary_email, primary_email_enc, parent_or_owner_name, parent_link_token",
      )
      .in("id", ids),
    supabaseAdmin
      .from("transport_notices")
      .select("member_id, kind")
      .eq("org_id", orgId)
      .in("kind", ["pickup_30", "pickup_60"])
      .gte("created_at", startIso),
  ]);
  const already = new Set((doneToday ?? []).map((n) => `${n.member_id}|${n.kind}`));
  // A bus child is the bus crew's responsibility from the moment they board, so
  // the closing-time warning is only for children who go home through the gate.
  const members = (memberRows ?? []).filter((row) => !row.uses_bus).map(decryptMemberRow);
  if (!members.length) return { sent: 0, stage };

  // One parent app link per family, used so the alert opens the right children.
  const linkTokens = [...new Set(members.map((m) => m.parent_link_token).filter(Boolean))] as string[];
  const { data: pwaRows } = linkTokens.length
    ? await supabaseAdmin
        .from("parent_pwa_tokens")
        .select("pwa_token, parent_link_token")
        .in("parent_link_token", linkTokens)
    : { data: [] as { pwa_token: string; parent_link_token: string }[] };
  const pwaByLink = new Map((pwaRows ?? []).map((r) => [r.parent_link_token, r.pwa_token]));

  let sent = 0;

  for (const member of members) {
    if (already.has(`${member.id}|${kind}`)) continue;

    const child = `${member.full_name}${member.identifier_code ? ` (${member.identifier_code})` : ""}`;
    const short = member.full_name.split(" ")[0] || member.full_name;
    // Written the way the school office would say it on the phone.
    const message =
      `${child} is still at ${org.name}. School closed at ${clock(closing)} and it is now ${clock(now)}. ` +
      `If someone else is collecting ${short} today, please let us know so the record is right.`;

    const { data: notice } = await supabaseAdmin
      .from("transport_notices")
      .insert({ org_id: org.id, member_id: member.id, kind, message })
      .select("id")
      .single();
    if (!notice) continue;

    // A late pick-up is a phone alert only. Email is reserved for gate scans,
    // boarding and drop-offs; nothing else leaves the app as mail.
    let pushed = 0;
    try {
      if (member.parent_link_token) {
        const { sendPushToParent, eventPush } = await import("./push-notifications.server");
        pushed = await sendPushToParent(
          member.parent_link_token,
          {
            ...eventPush(org.name, member.full_name, "still_waiting"),
            // A lock screen has room for one friendly sentence, so say it plainly.
            body: `${short} is still with us. School closed at ${clock(closing)}. Please come for ${short} or call the school.`,
            icon: "/icons/icon-192x192.png",
            tag: `pickup-${kind}-${member.id}`,
            data: {
              type: "pickup",
              url: pwaByLink.get(member.parent_link_token ?? "")
                ? `/parent/app/${pwaByLink.get(member.parent_link_token ?? "")}`
                : "/parent/app/",
            },
          },
          "gate_scans",
        );
      }
    } catch (error) {
      console.error("[pickup] reminder push failed", redactValue(error));
    }
    if (pushed) sent++;

    // Handled either way: this notice is a phone alert, so the school's email
    // sweep must never wait on it.
    await supabaseAdmin
      .from("transport_notices")
      .update({ emailed_at: new Date().toISOString() })
      .eq("id", notice.id);
  }

  return { sent, stage };
}

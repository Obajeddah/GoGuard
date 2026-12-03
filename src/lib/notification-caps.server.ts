// Server-only: how many emails one family may receive in a single day.
//
// A child can be scanned in and out more than once, and a bus can be tapped at
// every stop. Parents asked for a fixed ceiling instead of a letter per event:
// two gate emails a day (arrival and pick-up) and four bus emails a day (both
// legs of both rides). Push is not capped; only email is.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Lagos keeps one time zone all year, so a family's day starts at 23:00 UTC. */
export function familyDayStart(now: Date = new Date()): string {
  const lagos = new Date(now.getTime() + 60 * 60_000);
  lagos.setUTCHours(0, 0, 0, 0);
  return new Date(lagos.getTime() - 60 * 60_000).toISOString();
}

export const GATE_EMAILS_PER_DAY = 2;
export const RIDE_EMAILS_PER_DAY = 4;

/**
 * One arrival email and one pick-up email a day. A child scanned in twice, or
 * a card read again by mistake, never sends a second letter for the same
 * movement.
 */
export async function canEmailGate(
  memberId: string,
  actionType: string | null | undefined,
): Promise<boolean> {
  const action = actionType === "check_in" ? "check_in" : "check_out";
  const { count } = await supabaseAdmin
    .from("gate_logs")
    .select("id", { count: "exact", head: true })
    .eq("member_id", memberId)
    .not("emailed_at", "is", null)
    .gte("timestamp", familyDayStart());
  if ((count ?? 0) >= GATE_EMAILS_PER_DAY) return false;

  const { data: sameMove } = await supabaseAdmin
    .from("gate_logs")
    .select("id")
    .eq("member_id", memberId)
    .eq("action_type", action)
    .not("emailed_at", "is", null)
    .gte("timestamp", familyDayStart())
    .limit(1);
  return !sameMove?.length;
}

/** Four ride emails a day: boarded to school, dropped at school, boarded home, dropped home. */
export async function canEmailRide(memberId: string): Promise<boolean> {
  const { count } = await supabaseAdmin
    .from("transport_notices")
    .select("id", { count: "exact", head: true })
    .eq("member_id", memberId)
    .in("kind", ["pupil_boarded", "pupil_dropped_off"])
    .not("emailed_at", "is", null)
    .gte("created_at", familyDayStart());
  return (count ?? 0) < RIDE_EMAILS_PER_DAY;
}

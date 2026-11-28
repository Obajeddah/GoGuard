// Server-only: load with `await import()` inside server function handlers.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type PinCheck = "ok" | "wrong" | "locked";

/** Wrong codes allowed before the code locks for a quarter of an hour. */
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

/**
 * Checks the school's 4-digit edit code, with the same five-try lockout the
 * student edit function uses. Every admin action that changes or reveals a
 * record asks for this same code, so one code guards the whole school office.
 */
export async function checkEditPin(orgId: string, pin: string): Promise<PinCheck> {
  const { data: secret, error } = await supabaseAdmin
    .from("org_secrets")
    .select("edit_pin, failed_attempts, locked_until")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw new Error("We couldn't check your edit code. Please try again.");
  // A school that never set a code has none to check, so nothing unlocks.
  if (!secret) return "wrong";
  if (secret.locked_until && new Date(secret.locked_until) > new Date()) return "locked";

  if (secret.edit_pin !== pin) {
    const tries = (secret.failed_attempts ?? 0) + 1;
    const locked = tries >= MAX_TRIES;
    await supabaseAdmin
      .from("org_secrets")
      .update({
        failed_attempts: locked ? 0 : tries,
        locked_until: locked
          ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString()
          : secret.locked_until,
      })
      .eq("org_id", orgId);
    return "wrong";
  }

  await supabaseAdmin.from("org_secrets").update({ failed_attempts: 0 }).eq("org_id", orgId);
  return "ok";
}

/** Throws the message the school office should see for a failed check. */
export async function requireEditPin(orgId: string, pin: string): Promise<void> {
  const result = await checkEditPin(orgId, pin);
  if (result === "locked")
    throw new Error("Too many incorrect codes. Try again in 15 minutes.");
  if (result !== "ok")
    throw new Error(
      "That edit code is wrong. The administrator changes it in Settings, under Security.",
    );
}

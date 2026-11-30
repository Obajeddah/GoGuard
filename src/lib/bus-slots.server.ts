// Server-only: extra bus slots a school paid for. Load with `await import()`.
import type { SupabaseClient } from "@supabase/supabase-js";

export type BusSlotResult = "settled" | "already" | "unknown" | "mismatch";

/**
 * Marks a bus-slot payment as paid and adds the slots to the school, in one
 * database transaction, so the slots can never be credited twice for the same
 * reference. The database function also checks the amount taken against the
 * amount asked for; a mismatch changes nothing.
 */
export async function settleBusSlots(
  reference: string,
  paid: { amountKobo: number; currency: string },
): Promise<BusSlotResult> {
  if (!reference.startsWith("gb_")) return "unknown";
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // The helper function is added by goguard-bus-slots.sql, after the generated
  // types were written, so the client is used untyped here.
  const db = supabaseAdmin as unknown as SupabaseClient;
  const { data, error } = await db.rpc("settle_bus_slot_payment", {
    _reference: reference,
    _amount_kobo: paid.amountKobo,
    _currency: paid.currency,
  });
  if (error) {
    // The helper SQL has not been run yet: the payment stays pending and the
    // school is told nothing was taken, rather than being left half credited.
    console.error("[bus-slots] settle", error.message);
    return "unknown";
  }
  if (data === "settled" || data === "already" || data === "unknown" || data === "mismatch")
    return data;
  return "unknown";
}

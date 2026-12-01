import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Answers whether a sign-in account exists for an email, so a reset email is
 * only requested for addresses that actually have an account behind them.
 *
 * Every account GoGuard creates has a profile row, so that is the check. If the
 * lookup itself fails the answer is `null`, and the sign-in service decides:
 * it never sends a reset email for an address it does not know, so the person
 * still gets the same neutral message either way.
 */
export const emailHasAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ email: z.string().trim().email() }).parse(input))
  .handler(async ({ data }): Promise<{ known: boolean | null }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("email", data.email)
      .limit(1)
      .maybeSingle();
    if (error) return { known: null };
    return { known: !!row };
  });

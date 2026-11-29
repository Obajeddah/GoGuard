// Server-only: GoGuard finance access. Load with `await import()`.
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * GoGuard finance access is a platform role, not a school role. It is checked
 * on the server for every financial request, so hiding a screen is never the
 * only protection.
 */
export async function requireSuperAdmin(
  supabase: SupabaseClient,
  userId: string,
  claims: unknown,
): Promise<{ email: string }> {
  const { data, error } = await supabase.rpc("is_super_admin", { _user_id: userId });
  if (error)
    throw new Error(
      "Finance access is not switched on yet. Run supabase/pricing-engine.sql in Supabase first.",
    );
  if (data !== true) throw new Error("This section is for GoGuard finance administrators only.");
  const email = (claims as { email?: string } | null)?.email ?? "";
  return { email };
}

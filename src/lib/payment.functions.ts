import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLANS, planAmountKobo, planFits, quote } from "@/lib/billing";

/** Starts a Paystack checkout (card, bank transfer, USSD) for the signed-in school admin. */
export const startCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ plan: z.enum(["basic", "standard", "pro"]) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ url: string } | { error: string }> => {
    const { requireAdmin } = await import("@/lib/staff-guard.server");
    let orgId: string;
    try {
      const admin = await requireAdmin(context.supabase, context.userId, context.claims);
      if (admin.branchId) return { error: "Only headquarters can pay for the school's plan." };
      orgId = admin.orgId;
    } catch (e) {
      return {
        error:
          e instanceof Error ? e.message : "Only your school's administrator can make payments.",
      };
    }

    const { paystackKey, paystackRequest } = await import("@/lib/paystack.server");
    if (!paystackKey())
      return { error: "Online payment isn't switched on yet. Please try again soon." };

    const email = (context.claims as { email?: string }).email;
    if (!email) return { error: "Your account has no email address." };

    const reference = `gp_${crypto.randomUUID().replace(/-/g, "")}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The bill always follows what the school actually runs: one price for the
    // plan, then each campus and bus past the allowance, the same numbers the
    // pricing page shows.
    const [{ count: branchCount }, { count: busCount }] = await Promise.all([
      supabaseAdmin
        .from("branches")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId),
      supabaseAdmin
        .from("buses")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId),
    ]);
    const campuses = Math.max(1, branchCount ?? 1);
    const buses = busCount ?? 0;
    const fleet = { campuses, buses };
    const plan = PLANS[data.plan];
    if (!planFits(data.plan, fleet)) {
      if (campuses > plan.campuses)
        return {
          error:
            data.plan === "pro"
              ? `One Pro subscription covers ${plan.campuses} campuses and your school runs ${campuses}. Please contact us to arrange more.`
              : `Your school runs ${campuses} campuses, so ${plan.label} doesn't fit. Pro covers up to ${PLANS.pro.campuses}.`,
        };
      return {
        error: `${plan.label} doesn't include school buses and your school has ${buses}. Choose Standard or Pro to keep the buses running.`,
      };
    }
    const priced = quote(data.plan, fleet);
    const amount = planAmountKobo(data.plan, fleet);
    if (amount <= 0) return { error: "That plan could not be priced. Please try again." };
    const { error: insertError } = await supabaseAdmin
      .from("payments")
      .insert({
        org_id: orgId,
        plan: data.plan,
        amount_kobo: amount,
        reference,
        branch_count: campuses,
      });
    if (insertError) {
      console.error("[checkout] insert", insertError.message);
      return { error: "Couldn't start the payment. Please try again." };
    }

    const origin = new URL(getRequest().url).origin;
    try {
      const tx = await paystackRequest<{ authorization_url: string }>("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email,
          amount,
          currency: "NGN",
          reference,
          callback_url: `${origin}/payment`,
          channels: ["card", "bank_transfer", "ussd", "bank"],
          metadata: {
            org_id: orgId,
            plan: data.plan,
            campuses: priced.campuses,
            buses: priced.buses,
          },
        }),
      });
      return { url: tx.authorization_url };
    } catch {
      await supabaseAdmin.from("payments").update({ status: "failed" }).eq("reference", reference);
      return { error: "Paystack couldn't start the payment. Please try again." };
    }
  });

/** Called when Paystack sends the admin back; confirms the payment directly with Paystack. */
export const confirmPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reference: z.string().regex(/^gp_[a-f0-9]{32}$/) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ status: "paid" | "pending" | "failed" }> => {
    // RLS: admins only see their own school's payments.
    const { data: row } = await context.supabase
      .from("payments")
      .select("status")
      .eq("reference", data.reference)
      .maybeSingle();
    if (!row) return { status: "failed" };
    if (row.status === "success") return { status: "paid" };

    const { paystackRequest, settlePayment } = await import("@/lib/paystack.server");
    try {
      const tx = await paystackRequest<{ status: string; amount: number; currency: string }>(
        `/transaction/verify/${encodeURIComponent(data.reference)}`,
      );
      if (tx.status === "success") {
        const result = await settlePayment(data.reference, {
          amountKobo: tx.amount,
          currency: tx.currency,
        });
        return { status: result === "settled" || result === "already" ? "paid" : "failed" };
      }
      return { status: tx.status === "failed" || tx.status === "abandoned" ? "failed" : "pending" };
    } catch {
      return { status: "pending" };
    }
  });

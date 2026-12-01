import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLANS, planFits } from "@/lib/billing";
import { quoteSubscription } from "@/lib/pricing-engine";

/** Starts a Paystack checkout (card, bank transfer, USSD) for the signed-in school admin. */
export const startCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        plan: z.enum(["basic", "standard", "pro"]),
        cycle: z.enum(["monthly", "termly"]).optional(),
        // The growth calculator can pay for more pupils before they are
        // registered. It can never price below the school's real count.
        pupils: z.number().int().min(1).max(2_000).optional(),
        // Pro can be bought without school buses: 8,500 for each school's first
        // 100 pupils, no fleet tools.
        noBuses: z.boolean().optional(),
      })
      .parse(input),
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
    // The bill always follows what the school actually runs: its active pupils
    // decide the price band, then each school and active bus past the allowance
    // is added. Every number is worked out on the server from the live price
    // table, never from anything the browser sends.
    const { financeDb, loadPricingConfig, countOrgFleet, countBranchPupils } = await import(
      "@/lib/pricing.server"
    );
    const db = financeDb();
    const [fleet, config, byBranch] = await Promise.all([
      countOrgFleet(db, orgId),
      loadPricingConfig(db),
      countBranchPupils(db, orgId),
    ]);
    const campuses = fleet.branches;
    const buses = fleet.busesActive;
    // Paying for more pupils is allowed; paying for fewer pupils than the
    // school already has is not.
    const pupils = Math.max(1, fleet.pupilsActive, data.pupils ?? 0);
    // Every school is priced on its own pupils, and the extra schools' bands
    // add up in the plan's pupil capacity, so a school can only register what
    // it has paid for.
    const branchPupilTotal = byBranch.extras.reduce((sum, count) => sum + count, 0);
    const mainPupils = Math.max(byBranch.main, pupils - branchPupilTotal, 1);
    const plan = PLANS[data.plan];
    if (!planFits(data.plan, { campuses, buses })) {
      if (plan.maxCampuses !== null && campuses > plan.maxCampuses)
        return {
          error: `You run ${campuses} schools, so ${plan.label} doesn't fit. Pro covers as many schools as you run.`,
        };
      return {
        error: `${plan.label} doesn't include school buses and your school has ${buses}. Choose Standard or Pro to keep the buses running.`,
      };
    }
    const noBuses = data.plan === "pro" && data.noBuses === true;
    if (noBuses && buses > 0)
      return {
        error: `Pro without buses doesn't cover the ${buses} ${buses === 1 ? "bus" : "buses"} your school runs. Choose Pro with buses, or retire them first.`,
      };
    const priced = quoteSubscription(config, {
      plan: data.plan,
      pupils,
      mainPupils,
      branchPupils: byBranch.extras,
      schools: campuses,
      buses,
      noBuses,
      cycle: data.cycle ?? "monthly",
    });
    if (priced.needsCustomQuote)
      return {
        error: `You are pricing ${pupils} pupils, above our published 1,000. Please contact us for a tailored price.`,
      };
    const amount = priced.totalNaira * 100;
    if (amount <= 0) return { error: "That plan could not be priced. Please try again." };

    const paymentRow = {
      org_id: orgId,
      plan: data.plan,
      amount_kobo: amount,
      reference,
      branch_count: campuses,
      billing_months: priced.billingMonths,
    };
    let { error: insertError } = await db.from("payments").insert(paymentRow);
    // An older database without the termly column still takes a monthly payment,
    // but a termly payment is refused rather than charged for the wrong period.
    if (insertError && /billing_months/i.test(insertError.message)) {
      if (priced.billingMonths > 1)
        return {
          error:
            "Termly billing is not switched on yet. Choose monthly, or ask GoGuard to finish the setup.",
        };
      const retry = await db.from("payments").insert({
        org_id: orgId,
        plan: data.plan,
        amount_kobo: amount,
        reference,
        branch_count: campuses,
      });
      insertError = retry.error;
    }
    if (insertError) {
      console.error("[checkout] insert", insertError.message);
      return { error: "Couldn't start the payment. Please try again." };
    }

    // Record what is being bought so capacity and billing dates agree with the
    // payment. A price already agreed with a school is never overwritten here.
    try {
      const existing = await db
        .from("org_subscriptions")
        .select("org_id,monthly_naira")
        .eq("org_id", orgId)
        .maybeSingle();
      const capacityRow: Record<string, unknown> = {
        org_id: orgId,
        plan: data.plan,
        pupil_capacity: priced.includedPupilCapacity,
        included_buses: priced.includedBuses,
        extra_schools: priced.extraSchools,
        billing_cycle: priced.cycle,
        updated_at: new Date().toISOString(),
      };
      const rowsToWrite: Record<string, unknown>[] = [
        existing.data
          ? capacityRow
          : {
              ...capacityRow,
              monthly_naira: priced.monthlyNaira,
              termly_naira: quoteSubscription(config, {
                plan: data.plan,
                pupils,
                mainPupils,
                branchPupils: byBranch.extras,
                schools: campuses,
                buses,
                noBuses,
                cycle: "termly",
              }).totalNaira,
              status: "active",
            },
      ];
      await db.from("org_subscriptions").upsert(rowsToWrite, { onConflict: "org_id" });
    } catch (error) {
      console.error("[checkout] subscription record", error);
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
            campuses: priced.schools,
            buses: priced.activeBuses,
            pupils: priced.pupils,
            cycle: priced.cycle,
            billing_months: priced.billingMonths,
            no_buses: priced.noBuses,
          },
        }),
      });
      return { url: tx.authorization_url };
    } catch {
      await db.from("payments").update({ status: "failed" }).eq("reference", reference);
      return { error: "Paystack couldn't start the payment. Please try again." };
    }
  });

/** Called when Paystack sends the admin back; confirms the payment directly with Paystack. */
export const confirmPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ reference: z.string().regex(/^(gp|gb)_[a-f0-9]{32}$/) }).parse(input),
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
        const result = data.reference.startsWith("gb_")
          ? await (await import("@/lib/bus-slots.server")).settleBusSlots(data.reference, {
              amountKobo: tx.amount,
              currency: tx.currency,
            })
          : await settlePayment(data.reference, {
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

/**
 * Starts a Paystack checkout for extra bus slots: one bus at a time, priced from
 * the live price table, paid now. Head office only, and only for a school whose
 * plan already includes buses (Standard or Pro). The slots are added the moment
 * Paystack confirms, which lifts the school's bus ceiling straight away.
 */
export const startBusSlotCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ count: z.number().int().min(1).max(10) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<{ url: string } | { error: string }> => {
    const { requireAdmin } = await import("@/lib/staff-guard.server");
    let orgId: string;
    try {
      const admin = await requireAdmin(context.supabase, context.userId, context.claims);
      if (admin.branchId) return { error: "Only headquarters can buy more buses." };
      if (!admin.plan.transportActive)
        return {
          error: "Extra buses come with Standard and Pro. Choose a plan from Settings first.",
        };
      orgId = admin.orgId;
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : "Only your school's administrator can buy buses.",
      };
    }

    const { paystackKey, paystackRequest } = await import("@/lib/paystack.server");
    if (!paystackKey())
      return { error: "Online payment isn't switched on yet. Please try again soon." };

    const email = (context.claims as { email?: string }).email;
    if (!email) return { error: "Your account has no email address." };

    // Priced on the server from the live table, never from the browser.
    const { financeDb, loadPricingConfig } = await import("@/lib/pricing.server");
    const db = financeDb();
    // Buying buses only works once the school's record can hold them. The check
    // runs before any money is asked for, so nobody is charged for a slot the
    // database cannot keep.
    const { error: slotsReady } = await db
      .from("organizations")
      .select("extra_buses")
      .eq("id", orgId)
      .limit(1);
    if (slotsReady)
      return { error: "Buying extra buses isn't switched on yet. Please try again soon." };

    const config = await loadPricingConfig(db);
    const amount = config.extraBusNaira * data.count * 100;
    if (amount <= 0) return { error: "That could not be priced. Please try again." };

    const reference = `gb_${crypto.randomUUID().replace(/-/g, "")}`;
    const rows = {
      org_id: orgId,
      // The payment table has always described a bus purchase as `transport`.
      // The `gb_` reference is what marks it as bus slots, for both the app and
      // the settlement function, so it can never be mistaken for a plan payment.
      plan: "transport",
      amount_kobo: amount,
      reference,
      branch_count: data.count,
      billing_months: 1,
    };
    let { error: insertError } = await db.from("payments").insert(rows);
    if (insertError && /billing_months/i.test(insertError.message)) {
      const { billing_months: _ignored, ...rest } = rows;
      insertError = (await db.from("payments").insert(rest)).error;
    }
    if (insertError) {
      console.error("[bus slots] insert", insertError.message);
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
          metadata: { org_id: orgId, kind: "bus_slots", slots: data.count },
        }),
      });
      return { url: tx.authorization_url };
    } catch {
      await db.from("payments").update({ status: "failed" }).eq("reference", reference);
      return { error: "Paystack couldn't start the payment. Please try again." };
    }
  });

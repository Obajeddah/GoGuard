import { createFileRoute } from "@tanstack/react-router";

import { parsePaystackEvent } from "@/lib/paystack-webhook";

export const Route = createFileRoute("/api/public/paystack-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { paystackKey, paystackSignature, safeEqual, settlePayment } =
          await import("@/lib/paystack.server");
        const key = paystackKey();
        if (!key) return new Response("Not configured", { status: 503 });

        const raw = await request.text();
        const given = request.headers.get("x-paystack-signature") ?? "";
        const expected = await paystackSignature(raw, key);
        if (!safeEqual(given, expected)) return new Response("Invalid signature", { status: 401 });

        const parsed = parsePaystackEvent(raw);
        if (parsed.kind === "bad") return new Response("Bad request", { status: 400 });
        if (parsed.kind === "ignore") return new Response("ok");

        if (parsed.kind === "transfer") {
          if (parsed.event === "transfer.success" || parsed.transfer.status === "success") {
            const { settlePayoutTransferByReference } = await import("@/lib/marketer.functions");
            await settlePayoutTransferByReference(parsed.transfer.reference);
          } else if (parsed.event === "transfer.failed") {
            const { markPayoutTransferFailed } = await import("@/lib/marketer.functions");
            await markPayoutTransferFailed(parsed.transfer.reference, "Paystack reported a failed transfer.");
          }
          return new Response("ok");
        }

        try {
          // A bus-slot payment adds buses to the school, not plan time, so it is
          // settled by its own function. Both are safe to call twice.
          if (parsed.charge.reference.startsWith("gb_")) {
            const { settleBusSlots } = await import("@/lib/bus-slots.server");
            const slots = await settleBusSlots(parsed.charge.reference, {
              amountKobo: parsed.charge.amount,
              currency: parsed.charge.currency,
            });
            if (slots === "mismatch")
              console.error("[paystack] bus slot amount mismatch", parsed.charge.reference);
            return new Response("ok");
          }
          const result = await settlePayment(parsed.charge.reference, {
            amountKobo: parsed.charge.amount,
            currency: parsed.charge.currency,
          });
          if (result === "mismatch")
            console.error("[paystack] webhook amount/currency mismatch", parsed.charge.reference);
          // Calculate marketer commission if the payment was newly settled.
          if (result === "settled") {
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data: payment } = await supabaseAdmin
                .from("payments")
                .select("org_id, amount_kobo, plan")
                .eq("reference", parsed.charge.reference)
                .maybeSingle();
              if (payment?.org_id) {
                const { calculateCommissionCore } = await import("@/lib/marketer.functions");
                await calculateCommissionCore({
                  orgId: payment.org_id,
                  paymentAmountNaira: Math.round(payment.amount_kobo / 100),
                  isNewSubscription: true,
                }).catch((e: unknown) => console.error("[commission] calculation failed", e));
              }
            } catch (e) {
              console.error("[commission] error", e);
            }
          }
          return new Response("ok");
        } catch (error) {
          console.error("[paystack] webhook settlement failed", error);
          return new Response("Try again", { status: 500 });
        }
      },
    },
  },
});

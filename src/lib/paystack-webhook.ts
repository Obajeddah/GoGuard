import { z } from "zod";

// The outer envelope is loose so unrelated Paystack events can be acknowledged
// without treating them as malformed. Once we know it is a charge, its fields
// must be complete before we touch a payment row.
const envelopeSchema = z.object({
  event: z.string(),
  data: z.unknown(),
});

const chargeSchema = z.object({
  // `gp_` pays for a plan, `gb_` pays for extra buses.
  reference: z.string().regex(/^(gp|gb)_[a-f0-9]{32}$/),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: z.string(),
});

const transferSchema = z.object({
  reference: z.string().regex(/^po_[0-9a-f-]{36}$/),
  status: z.string(),
  amount: z.number().int().positive().optional(),
});

export type ChargeSuccess = z.infer<typeof chargeSchema>;
export type TransferSuccess = z.infer<typeof transferSchema>;

export type ParsedWebhook =
  | { kind: "bad" }
  | { kind: "ignore" }
  | { kind: "charge"; charge: ChargeSuccess }
  | { kind: "transfer"; event: string; transfer: TransferSuccess };

/** Parses a verified Paystack body without ever settling a payment. */
export function parsePaystackEvent(raw: string): ParsedWebhook {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { kind: "bad" };
  }
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) return { kind: "bad" };

  if (envelope.data.event === "charge.success") {
    const charge = chargeSchema.safeParse(envelope.data.data);
    if (!charge.success) return { kind: "bad" };
    // Failed, abandoned or pending charges must never extend an entitlement.
    if (charge.data.status !== "success") return { kind: "ignore" };
    return { kind: "charge", charge: charge.data };
  }

  if (envelope.data.event.startsWith("transfer.")) {
    const transfer = transferSchema.safeParse(envelope.data.data);
    if (!transfer.success) return { kind: "bad" };
    return { kind: "transfer", event: envelope.data.event, transfer: transfer.data };
  }

  return { kind: "ignore" };
}

// Server-only Paystack helpers. Never import from route or component files.

const API = "https://api.paystack.co";

export function paystackKey(): string | null {
  return process.env["PAYSTACK_SECRET_KEY"] || null;
}

export async function paystackRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = paystackKey();
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: T;
  };
  if (!res.ok || !body.status || !body.data) {
    console.error("[paystack]", path, res.status, body.message);
    throw new Error(body.message || `Paystack request failed (${res.status})`);
  }
  return body.data;
}

/** Hex HMAC-SHA512 of the raw body, as Paystack sends in `x-paystack-signature`. */
export async function paystackSignature(rawBody: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(rawBody));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Marks a pending payment as paid and extends the school's subscription.
 * Safe to call more than once for the same reference (webhook + return page).
 */
export async function settlePayment(
  reference: string,
  paid: { amountKobo: number; currency: string },
): Promise<"settled" | "already" | "unknown" | "mismatch"> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("settle_paystack_payment", {
    _reference: reference,
    _amount_kobo: paid.amountKobo,
    _currency: paid.currency,
  });
  if (error) throw new Error("Payment access could not be updated. Please retry verification.");
  if (data === "settled" || data === "already" || data === "unknown" || data === "mismatch")
    return data;
  throw new Error("Unexpected payment verification result");
}

/** Normalises a bank name so casing and punctuation cannot break a match. */
export function normalizeBankName(name: string): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/bank|plc|limited|ltd|group|nigeria|ng/g, "");
}

/** Returns Paystack's bank list for Nigeria. */
export async function listPaystackBanks(): Promise<Array<{ name: string; code: string }>> {
  return paystackRequest<Array<{ name: string; code: string }>>("/bank?currency=NGN&country=nigeria");
}

/** Resolves a free text bank name to a Paystack bank code. */
export async function resolveBankCode(
  bankName: string,
): Promise<{ code: string; name: string } | null> {
  const banks = await listPaystackBanks();
  const target = normalizeBankName(bankName);
  if (!target) return null;
  for (const bank of banks) {
    if (normalizeBankName(bank.name) === target) return { code: bank.code, name: bank.name };
  }
  const candidates = banks.filter((bank) => {
    const normalised = normalizeBankName(bank.name);
    return normalised.includes(target) || target.includes(normalised);
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.name.length - b.name.length);
  const first = candidates[0];
  if (!first) return null;
  return { code: first.code, name: first.name };
}

/** Creates a Paystack transfer recipient for a Nigerian bank account. */
export async function createTransferRecipient(input: {
  name: string;
  accountNumber: string;
  bankCode: string;
}): Promise<{ recipient_code: string }> {
  return paystackRequest<{ recipient_code: string }>("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type: "nuban",
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: "NGN",
    }),
  });
}

/** Starts a Paystack transfer to a recipient. */
export async function initiateTransfer(input: {
  amountKobo: number;
  recipientCode: string;
  reason: string;
  reference: string;
}): Promise<{ transfer_code: string; reference: string; status: string }> {
  return paystackRequest<{ transfer_code: string; reference: string; status: string }>(
    "/transfer",
    {
      method: "POST",
      body: JSON.stringify({
        source: "balance",
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reason: input.reason,
        reference: input.reference,
      }),
    },
  );
}

/** Verifies a Paystack transfer by reference. */
export async function verifyTransfer(
  reference: string,
): Promise<{ status: string; amount: number; reference: string; transfer_code?: string }> {
  return paystackRequest<{ status: string; amount: number; reference: string; transfer_code?: string }>(
    `/transfer/verify/${encodeURIComponent(reference)}`,
  );
}

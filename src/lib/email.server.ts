// Server-only email provider adapter. Never import from a route or component file.

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The school name shown as the sender, e.g. "Greenfield Academy - via GoGuard". */
  fromName?: string;
  /** Where a reply should go, so the recipient can answer the sender directly. */
  replyTo?: string;
}

/** A hung provider socket must not hold a function open until the platform kills it. */
export const EMAIL_TIMEOUT_MS = 12_000;
export const EMAIL_MAX_ATTEMPTS = 3;
const MAX_BACKOFF_MS = 8_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Rate limits and provider faults are worth another try; a bad address is not. */
export function isRetryableEmailStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export function emailRetryDelayMs(attempt: number, retryAfterSeconds?: number | null): number {
  if (retryAfterSeconds && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds * 1000, MAX_BACKOFF_MS);
  }
  const base = Math.min(500 * 2 ** Math.max(0, attempt), MAX_BACKOFF_MS);
  return base + Math.floor(Math.random() * 250);
}

/** Pull the bare address out of EMAIL_FROM, keeping its domain for replies. */
function senderAddress(configured: string): string {
  const inside = configured.match(/<([^>]+)>/);
  return (inside?.[1] ?? configured).trim();
}

export function emailConfigured(): boolean {
  return Boolean(
    process.env["EMAIL_FROM"] && (process.env["RESEND_API_KEY"] || process.env["EMAIL_API_URL"]),
  );
}

/**
 * Sends one email through Resend when configured, or through a generic JSON
 * webhook (EMAIL_API_URL + optional EMAIL_API_KEY) for self-hosting. Fails
 * closed when neither is configured so queued rows stay pending.
 *
 * Each attempt has a hard timeout and is retried twice on a rate limit, a
 * provider fault or a network error. A 4xx about the address fails at once.
 */
export async function sendEmail(mail: OutgoingEmail): Promise<void> {
  const configuredFrom = process.env["EMAIL_FROM"];
  const resendKey = process.env["RESEND_API_KEY"];
  const url = process.env["EMAIL_API_URL"];
  if (!configuredFrom || (!resendKey && !url))
    throw new Error("Email provider is not configured");
  // Parents should see their own school first, then GoGuard, so a school name
  // is part of the sender line whenever one is known.
  const school = mail.fromName?.trim();
  const from = school
    ? `${school} - via GoGuard <${senderAddress(configuredFrom)}>`
    : configuredFrom;

  const resend = Boolean(resendKey);
  const endpoint = resend ? "https://api.resend.com/emails" : url!;
  const apiKey = resend ? resendKey! : process.env["EMAIL_API_KEY"];
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

  const body = JSON.stringify(
    resend
      ? {
          from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
        }
      : {
          from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
        },
  );

  for (let attempt = 0; attempt < EMAIL_MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      });
    } catch (error) {
      if (attempt === EMAIL_MAX_ATTEMPTS - 1) throw error;
      await sleep(emailRetryDelayMs(attempt));
      continue;
    }

    if (response.ok) return;

    const detail = await response.text().catch(() => "");
    const error = new Error(
      `Email provider rejected the message (${response.status}): ${detail.slice(0, 300)}`,
    );
    if (!isRetryableEmailStatus(response.status) || attempt === EMAIL_MAX_ATTEMPTS - 1) {
      throw error;
    }

    const retryAfter = Number(response.headers.get("retry-after"));
    await sleep(emailRetryDelayMs(attempt, Number.isFinite(retryAfter) ? retryAfter : null));
  }
}

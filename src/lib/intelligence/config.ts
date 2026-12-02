/**
 * GoGuard Intelligence: measured, testable rules.
 *
 * Prices are Google's published Gemini API rates in US dollars per million
 * tokens. They are kept here so the management dashboard can show a real
 * estimated spend instead of a guess, and so a price change is one edit.
 * Verified against ai.google.dev/gemini-api/docs/pricing on 2 December 2026.
 */

export type ModelRate = {
  /** US dollars per million input tokens. */
  input: number;
  /** US dollars per million output tokens, including thinking tokens. */
  output: number;
  /** No charge while the free tier applies. */
  freeTier: boolean;
  /** Promotional window, if Google published one. */
  note?: string;
};

/**
 * The default is a stable, generally available Flash model. `gemini-3.5-flash-lite`
 * is the cheaper fallback and can be selected with INTELLIGENCE_MODEL without a
 * code change.
 */
export const DEFAULT_MODEL = "gemini-3.8-flash";
export const DEFAULT_PROVIDER = "gemini";

export const MODEL_RATES: Record<string, ModelRate> = {
  "gemini-3.8-flash": {
    input: 0.75,
    output: 3.75,
    freeTier: true,
    note: "Promotional rate through 31 December 2026. $1.50 / $7.50 from 1 January 2027.",
  },
  "gemini-3.6-flash": {
    input: 0.75,
    output: 3.75,
    freeTier: true,
    note: "Promotional rate through 31 December 2026. $1.50 / $7.50 from 1 January 2027.",
  },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5, freeTier: true },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5, freeTier: true },
};

/** Rates that take effect on 1 January 2027 for the 3.6 and 3.8 Flash models. */
const PROMO_ENDS = Date.UTC(2026, 11, 31, 23, 59, 59);
const POST_PROMO: Record<string, ModelRate> = {
  "gemini-3.8-flash": { input: 1.5, output: 7.5, freeTier: true },
  "gemini-3.6-flash": { input: 1.5, output: 7.5, freeTier: true },
};

export function rateFor(model: string, at: Date = new Date()): ModelRate {
  if (at.getTime() > PROMO_ENDS && POST_PROMO[model]) return POST_PROMO[model]!;
  return MODEL_RATES[model] ?? MODEL_RATES[DEFAULT_MODEL]!;
}

/**
 * Rough token estimate for budgeting and for the fallback when a provider does
 * not return usage. Four characters per token is deliberately conservative for
 * English and Nigerian English; it only ever over-reserves, never under.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** US dollars to micro-USD (1e-6 USD), the unit stored in the database. */
export function costMicros(
  inputTokens: number,
  outputTokens: number,
  model: string,
  at = new Date(),
): number {
  const rate = rateFor(model, at);
  const dollars = (inputTokens / 1_000_000) * rate.input + (outputTokens / 1_000_000) * rate.output;
  return Math.max(0, Math.round(dollars * 1_000_000));
}

/** The monthly limit in micro-USD, from a budget in pounds. */
export function budgetLimitMicros(budgetGbp: number, usdPerGbp: number): number {
  const gbp = Number.isFinite(budgetGbp) ? Math.max(0, budgetGbp) : 5;
  const fx = Number.isFinite(usdPerGbp) ? Math.max(0.5, usdPerGbp) : 1.35;
  return Math.round(gbp * fx * 1_000_000);
}

export function microsToGbp(micros: number, usdPerGbp: number): number {
  const fx = Number.isFinite(usdPerGbp) && usdPerGbp > 0 ? usdPerGbp : 1.35;
  return Math.max(0, micros) / 1_000_000 / fx;
}

export type GuardLimits = {
  perUserHourly: number;
  perSchoolDaily: number;
  maxOutputTokens: number;
  retentionDays: number;
  /** A repeated send inside this window is treated as a double tap. */
  duplicateWindowMs: number;
};

export const DEFAULT_LIMITS: GuardLimits = {
  perUserHourly: 30,
  perSchoolDaily: 200,
  maxOutputTokens: 700,
  retentionDays: 90,
  duplicateWindowMs: 2500,
};

/** Friendly text for a provider or network failure. Never includes a stack trace. */
export function providerFailureMessage(status?: number): string {
  if (status === 401 || status === 403)
    return "Guard can't reach its AI provider at the moment. The GoGuard team has been alerted.";
  if (status === 429)
    return "Guard is handling a lot of questions right now. Please try again in a minute.";
  if (status === 400)
    return "That question couldn't be processed. Try rephrasing it in a few words.";
  if (status && status >= 500)
    return "The AI provider is having a moment. Please try again shortly.";
  return "Guard couldn't finish that answer. Check your connection and try again.";
}

/** Trimmed page label for the model, from the route the admin is viewing. */
export function pageLabel(path: string): string {
  const clean = path.split("?")[0]?.replace(/\/+$/, "") || "/";
  const known: Record<string, string> = {
    "/dashboard": "the live dashboard",
    "/members": "the pupils list",
    "/reports": "reports",
    "/attendance": "attendance",
    "/fleet": "fleet and buses",
    "/team": "team accounts",
    "/settings": "settings",
    "/settings#usage": "usage and payments",
    "/finance": "GoGuard finance",
    "/intelligence": "Intelligence management",
  };
  if (known[clean]) return known[clean]!;
  if (clean === "/") return "the dashboard";
  return clean.replace(/^\//, "").replace(/[-/]/g, " ");
}

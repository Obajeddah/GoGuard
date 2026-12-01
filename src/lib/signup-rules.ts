import { isPlanId, type PlanId } from "./billing";

/**
 * The plan is a pricing choice made on the signup form, but free time is never
 * client-controlled: every school gets the same onboarding month, whatever plan
 * it picks. The server records the plan on the sign-up ticket and the database
 * derives the plan from it.
 */
export function signupPlan(value: unknown): PlanId {
  return typeof value === "string" && isPlanId(value) ? value : "basic";
}

export function signupMetadata(ticket: string, plan: PlanId) {
  return { signup_ticket: ticket, plan };
}

export function captchaConfigured(siteKey: string | undefined, secretKey: string | undefined) {
  return Boolean(siteKey && secretKey);
}

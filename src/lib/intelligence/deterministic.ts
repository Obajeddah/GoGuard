/**
 * Cheap answers that need no provider call.
 *
 * Plan dates, counts and identity are already known on the server. Answering
 * them here is faster, free and impossible to hallucinate, which is exactly
 * what the cost target needs.
 */
import type { SchoolContext } from "./prompt";

export type DeterministicAnswer = { text: string; kind: string };

function dateText(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value.length <= 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function planLabel(plan: string): string {
  if (plan === "pro") return "Pro";
  if (plan === "standard") return "Standard";
  if (plan === "basic") return "Basic";
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

const ASKS_IDENTITY =
  /\b(who|what)\s+(are|r)\s+(you|u)\b|\bare you (a )?(human|bot|robot|ai|real)\b|\bwhat is guard\b/i;
const ASKS_CAPABILITY = /\bwhat (can|do) (you|u) do\b|\bhow can you help\b|\bwhat are you for\b/i;
const ASKS_PLAN =
  /\b(my|our|the)\s+(plan|subscription)\b|\bwhat plan\b|\bwhen (does|will) (my|our|the)?\s*(plan|subscription)?\s*(expire|end|renew)\b|\bnext (payment|billing)\b|\bpaid until\b|\bhow much (do|am) (i|we) pay\b/i;
const ASKS_PUPILS = /\bhow many (pupils|students|children|learners)\b/i;
const ASKS_BUSES = /\bhow many (buses|bus)\b/i;

export function deterministicAnswer(
  question: string,
  school: SchoolContext | null,
): DeterministicAnswer | null {
  const text = question.trim();
  if (!text) return null;

  if (ASKS_IDENTITY.test(text)) {
    return {
      kind: "identity",
      text: "I'm Guard, the AI assistant inside GoGuard Intelligence. FlowX builds the assistant and Google provides the AI model. I can explain how GoGuard works, look up your school's plan and counts, and point you to the right screen. I can't change anything on your account, but I can create a support ticket when a person is needed.",
    };
  }

  if (ASKS_CAPABILITY.test(text)) {
    return {
      kind: "capability",
      text: 'I can help with pupils, gate passes and scanning, attendance, buses and tracking, parent alerts, branches, team accounts, security and billing. I can also see your school\'s plan and counts. Ask me a question in your own words, for example "why can\'t I add another bus?" or "how do parents get alerts?".',
    };
  }

  if (!school) return null;

  if (ASKS_PLAN.test(text)) {
    const plan = planLabel(school.plan);
    const lines = [`You're on the ${plan} plan for ${school.name}.`];
    const paid = dateText(school.paidUntil);
    const trial = dateText(school.trialEndsAt);
    if (school.subscriptionStatus === "cancelled") {
      lines.push(
        "The subscription is marked as cancelled, so some features may pause after the current period.",
      );
    } else if (paid) {
      lines.push(`The current period runs to ${paid}.`);
    } else if (trial) {
      lines.push(`Your free month ends on ${trial}.`);
    }
    if (typeof school.pupilsActive === "number")
      lines.push(
        `You have ${school.pupilsActive} active ${school.pupilsActive === 1 ? "pupil" : "pupils"}.`,
      );
    if (typeof school.busesTotal === "number" && school.plan !== "basic")
      lines.push(
        `${school.busesTotal} ${school.busesTotal === 1 ? "bus is" : "buses are"} set up.`,
      );
    lines.push(
      "Open Settings, then Usage & payments for the exact amount, the limit bars and your receipts.",
    );
    return { kind: "plan", text: lines.join(" ") };
  }

  if (ASKS_PUPILS.test(text) && typeof school.pupilsActive === "number") {
    return {
      kind: "pupils",
      text: `Your school has ${school.pupilsActive} active ${school.pupilsActive === 1 ? "pupil" : "pupils"} on record. Withdrawn, graduated and archived pupils are not counted. Open Pupils for the full list, or Attendance for the per-class monthly view.`,
    };
  }

  if (ASKS_BUSES.test(text) && typeof school.busesTotal === "number") {
    return {
      kind: "buses",
      text: `Your school has ${school.busesTotal} ${school.busesTotal === 1 ? "bus" : "buses"} set up. Open Fleet to see each bus, its crew and its pupils. The plan sets the bus allowance, and the Add bus button locks when every allowed bus is in use.`,
    };
  }

  return null;
}

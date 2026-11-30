import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  SUPPORT_PERSONA,
  SUPPORT_PRODUCT_MAP,
  schoolFactsBlock,
} from "@/lib/support-knowledge";

/**
 * The in-app support chat in Settings.
 *
 * It is deliberately read-only: the assistant gets the signed-in school's own
 * figures (plan, limits, counts) and the product map, and nothing else. It has
 * no tool that writes, so it cannot change a plan, add a bus or touch another
 * school even if a message tells it to. The model key lives only in the
 * environment, never in the browser bundle.
 */

const SUPPORT_EMAIL = "admin@goguard.ng";
const MESSAGES_PER_HOUR = 25;

const recent = new Map<string, number[]>();

function overBudget(userId: string): boolean {
  const now = Date.now();
  const windowStart = now - 60 * 60 * 1000;
  const stamp = (recent.get(userId) ?? []).filter((t) => t > windowStart);
  if (stamp.length >= MESSAGES_PER_HOUR) {
    recent.set(userId, stamp);
    return true;
  }
  stamp.push(now);
  recent.set(userId, stamp);
  // Keep the map from growing with every school that ever asked.
  if (recent.size > 500) {
    for (const [id, times] of recent) {
      if (!times.some((t) => t > windowStart)) recent.delete(id);
    }
  }
  return false;
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** The model endpoint. Any OpenAI-compatible provider works. */
function modelConfig() {
  const key =
    process.env["SUPPORT_AI_KEY"] ??
    process.env["ZAI_API_KEY"] ??
    process.env["OPENAI_API_KEY"] ??
    "";
  const base = (
    process.env["SUPPORT_AI_BASE"] ??
    process.env["ZAI_API_BASE"] ??
    "https://api.z.ai/api/paas/v4"
  ).replace(/\/+$/, "");
  const model = process.env["SUPPORT_AI_MODEL"] ?? process.env["ZAI_MODEL"] ?? "glm-4-flash";
  return { key, base, model };
}

async function callModel(messages: ChatMessage[]): Promise<string> {
  const { key, base, model } = modelConfig();
  if (!key) throw new Error("no_support_ai_key");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 700,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Provider bodies can contain the key prefix or account names: log the
      // status only and answer with a friendly line.
      console.error(`[support] provider returned ${res.status}`);
      throw new Error("provider_error");
    }
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = body.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) throw new Error("empty_reply");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

type SchoolFacts = {
  school?: string | undefined;
  plan?: string | undefined;
  plan_paid_until?: string | null | undefined;
  free_month_ends?: string | null | undefined;
  bought_buses?: number | undefined;
  billing_cycle?: string | undefined;
  subscription_status?: string | undefined;
  pupil_capacity?: number | undefined;
  plan_included_buses?: number | undefined;
  monthly_price_naira?: number | undefined;
  termly_price_naira?: number | undefined;
  next_billing_date?: string | null | undefined;
  grace_until?: string | null | undefined;
  pupils_active?: number | undefined;
  pupils_total?: number | undefined;
  schools_or_branches?: number | undefined;
  buses_active?: number | undefined;
  buses_total?: number | undefined;
};

/** Counts and plan facts for one school. Never throws: missing data is skipped. */
async function factsFor(orgId: string): Promise<SchoolFacts> {
  const facts: SchoolFacts = {};
  try {
    const { financeDb, countOrgFleet, loadSubscription } = await import("@/lib/pricing.server");
    const db = financeDb();
    const [org, fleet, sub] = await Promise.all([
      db
        .from("organizations")
        .select("name, plan, paid_until, trial_ends_at, extra_buses")
        .eq("id", orgId)
        .maybeSingle(),
      countOrgFleet(db, orgId),
      loadSubscription(db, orgId),
    ]);
    if (org.data) {
      const row = org.data as {
        name?: string;
        plan?: string;
        paid_until?: string | null;
        trial_ends_at?: string | null;
        extra_buses?: number;
      };
      facts.school = row.name;
      facts.plan = sub?.plan ?? row.plan ?? "basic";
      facts.plan_paid_until = row.paid_until ?? null;
      facts.free_month_ends = row.trial_ends_at ?? null;
      facts.bought_buses = Math.max(0, row.extra_buses ?? 0);
    }
    if (sub) {
      facts.billing_cycle = sub.billing_cycle;
      facts.subscription_status = sub.status;
      facts.pupil_capacity = sub.pupil_capacity;
      facts.plan_included_buses = sub.included_buses;
      facts.monthly_price_naira = sub.monthly_naira;
      facts.termly_price_naira = sub.termly_naira;
      facts.next_billing_date = sub.next_billing_date;
      facts.grace_until = sub.grace_until;
    }
    facts.pupils_active = fleet.pupilsActive;
    facts.pupils_total = fleet.pupilsTotal;
    facts.schools_or_branches = fleet.branches;
    facts.buses_active = fleet.busesActive;
    facts.buses_total = fleet.busesTotal;
  } catch (error) {
    console.error("[support] could not load school facts", error);
  }
  return facts;
}

export const askSupport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        message: z.string().trim().min(1, "Type a question first.").max(1500),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string().max(2000),
            }),
          )
          .max(12)
          .default([]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: profile }, { data: roles }] = await Promise.all([
        supabaseAdmin.from("profiles").select("org_id").eq("id", context.userId).maybeSingle(),
        supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId),
      ]);
      if (!profile?.org_id) {
        return { ok: false as const, error: "This account isn't linked to a school yet." };
      }
      if (!roles?.some((r) => r.role === "admin")) {
        return {
          ok: false as const,
          error: "Support chat is for school administrators. Ask your head office for help.",
        };
      }
      if (overBudget(context.userId)) {
        return {
          ok: false as const,
          error: `You've asked a lot of questions in the last hour. Please try again shortly, or email ${SUPPORT_EMAIL}.`,
        };
      }

      const facts = await factsFor(profile.org_id);
      const messages: ChatMessage[] = [
        { role: "system", content: SUPPORT_PERSONA },
        { role: "system", content: SUPPORT_PRODUCT_MAP },
        { role: "system", content: schoolFactsBlock(facts) },
        ...data.history.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: data.message },
      ];
      const reply = await callModel(messages);
      return { ok: true as const, reply };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown";
      if (reason === "no_support_ai_key") {
        console.warn("[support] SUPPORT_AI_KEY is not set; support chat is off");
        return {
          ok: false as const,
          error: `Support chat isn't switched on yet. Please email ${SUPPORT_EMAIL} and we'll help.`,
        };
      }
      console.error("[support] failed", reason);
      return {
        ok: false as const,
        error: `Support chat couldn't answer just now. Please try again in a moment, or email ${SUPPORT_EMAIL}.`,
      };
    }
  });

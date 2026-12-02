// Server-only: the Intelligence management dashboard. Super administrators only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { budgetLimitMicros, microsToGbp } from "./config";
import { modelId, providerId } from "./provider.server";
import { loadSettings } from "./store.server";
import type { IntelligenceOverview, IntelligenceSettings, KnowledgeRow } from "./types";

function admin(): SupabaseClient {
  return supabaseAdmin as unknown as SupabaseClient;
}

type UsageRow = {
  org_id: string;
  day: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_micros: number;
};

async function count(table: string, column?: string, value?: string) {
  let query = admin().from(table).select("id", { count: "exact", head: true });
  if (column && value !== undefined) query = query.eq(column, value);
  const { count: total } = await query;
  return total ?? 0;
}

export async function loadOverview(): Promise<IntelligenceOverview> {
  const stored = await loadSettings();
  // Show the model that is actually active, including any environment override.
  const settings = { ...stored, provider: providerId(), model: modelId() };
  const client = admin();
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  const monthKey = monthStart.toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const [
    usageResult,
    orgsResult,
    accessResult,
    ticketsResult,
    questionsResult,
    errorsResult,
    latencyResult,
    feedbackResult,
  ] = await Promise.all([
    client
      .from("intelligence_usage")
      .select("org_id,day,requests,prompt_tokens,completion_tokens,cost_micros")
      .limit(20000),
    client.from("organizations").select("id,name").order("name"),
    client.from("intelligence_school_access").select("org_id,enabled,daily_message_limit,note"),
    client
      .from("intelligence_tickets")
      .select("id,reference,org_id,category,summary,priority,status,created_at")
      .order("created_at", { ascending: false })
      .limit(20),
    client
      .from("intelligence_questions")
      .select("id,org_id,question,status,created_at")
      .order("created_at", { ascending: false })
      .limit(20),
    client
      .from("intelligence_events")
      .select("id,code,message,created_at")
      .order("created_at", { ascending: false })
      .limit(12),
    client
      .from("intelligence_messages")
      .select("latency_ms")
      .not("latency_ms", "is", null)
      .order("created_at", { ascending: false })
      .limit(300),
    client.from("intelligence_feedback").select("rating"),
  ]);

  const usage = (usageResult.data ?? []) as unknown as UsageRow[];
  const orgs = (orgsResult.data ?? []) as unknown as { id: string; name: string }[];
  const orgName = new Map(orgs.map((org) => [org.id, org.name]));
  const access = (accessResult.data ?? []) as unknown as {
    org_id: string;
    enabled: boolean;
    daily_message_limit: number | null;
    note: string | null;
  }[];
  const tickets = (ticketsResult.data ?? []) as unknown as {
    id: string;
    reference: string;
    org_id: string;
    category: string;
    summary: string;
    priority: string;
    status: string;
    created_at: string;
  }[];
  const questions = (questionsResult.data ?? []) as unknown as {
    id: string;
    org_id: string;
    question: string;
    status: string;
    created_at: string;
  }[];
  const errors = (errorsResult.data ?? []) as unknown as {
    id: string;
    code: string;
    message: string | null;
    created_at: string;
  }[];
  const latencies = ((latencyResult.data ?? []) as unknown as { latency_ms: number }[])
    .map((row) => row.latency_ms)
    .filter((value) => typeof value === "number" && value >= 0);
  const feedback = (feedbackResult.data ?? []) as unknown as { rating: number }[];

  const totals = usage.reduce(
    (sum, row) => {
      sum.promptTokens += Number(row.prompt_tokens) || 0;
      sum.completionTokens += Number(row.completion_tokens) || 0;
      sum.costMicros += Number(row.cost_micros) || 0;
      if (row.day === today) sum.todayRequests += Number(row.requests) || 0;
      if (row.day >= monthKey) {
        sum.monthRequests += Number(row.requests) || 0;
        sum.monthCostMicros += Number(row.cost_micros) || 0;
      }
      return sum;
    },
    {
      promptTokens: 0,
      completionTokens: 0,
      costMicros: 0,
      todayRequests: 0,
      monthRequests: 0,
      monthCostMicros: 0,
    },
  );

  const bySchoolMap = new Map<
    string,
    { requests: number; promptTokens: number; completionTokens: number; costMicros: number }
  >();
  for (const row of usage) {
    const entry = bySchoolMap.get(row.org_id) ?? {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      costMicros: 0,
    };
    entry.requests += Number(row.requests) || 0;
    entry.promptTokens += Number(row.prompt_tokens) || 0;
    entry.completionTokens += Number(row.completion_tokens) || 0;
    entry.costMicros += Number(row.cost_micros) || 0;
    bySchoolMap.set(row.org_id, entry);
  }
  const accessByOrg = new Map(access.map((row) => [row.org_id, row]));

  const [conversations, messages, openTickets] = await Promise.all([
    count("intelligence_conversations"),
    count("intelligence_messages"),
    count("intelligence_tickets", "status", "open"),
  ]);

  return {
    settings,
    totals: {
      conversations,
      messages,
      promptTokens: totals.promptTokens,
      completionTokens: totals.completionTokens,
      costMicros: totals.costMicros,
      costGbp: microsToGbp(totals.costMicros, settings.usdPerGbp),
      todayRequests: totals.todayRequests,
      monthRequests: totals.monthRequests,
      monthCostMicros: totals.monthCostMicros,
      budgetMicros: budgetLimitMicros(settings.monthlyBudgetGbp, settings.usdPerGbp),
      averageLatencyMs:
        latencies.length > 0
          ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
          : 0,
      positiveFeedback: feedback.filter((row) => row.rating > 0).length,
      negativeFeedback: feedback.filter((row) => row.rating < 0).length,
      openTickets,
      unanswered: questions.filter((row) => row.status === "open").length,
    },
    bySchool: orgs.map((org) => {
      const entry = bySchoolMap.get(org.id);
      const row = accessByOrg.get(org.id);
      return {
        orgId: org.id,
        name: org.name,
        requests: entry?.requests ?? 0,
        promptTokens: entry?.promptTokens ?? 0,
        completionTokens: entry?.completionTokens ?? 0,
        costMicros: entry?.costMicros ?? 0,
        enabled: row?.enabled !== false,
      };
    }),
    recentQuestions: questions.map((row) => ({
      id: row.id,
      question: row.question,
      orgName: orgName.get(row.org_id) ?? "Unknown school",
      createdAt: row.created_at,
      status: row.status,
    })),
    recentTickets: tickets.map((row) => ({
      id: row.id,
      reference: row.reference,
      orgName: orgName.get(row.org_id) ?? "Unknown school",
      category: row.category,
      summary: row.summary,
      priority: row.priority,
      status: row.status,
      createdAt: row.created_at,
    })),
    errors: errors.map((row) => ({
      id: row.id,
      code: row.code,
      message: row.message,
      createdAt: row.created_at,
    })),
    access: orgs.map((org) => {
      const row = accessByOrg.get(org.id);
      return {
        orgId: org.id,
        name: org.name,
        enabled: row?.enabled !== false,
        dailyLimit: row?.daily_message_limit ?? null,
        note: row?.note ?? null,
      };
    }),
  };
}

export async function listKnowledge(): Promise<KnowledgeRow[]> {
  const { data, error } = await admin()
    .from("intelligence_knowledge")
    .select("id,org_id,title,category,content,keywords,status,source,updated_at")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[intelligence] knowledge list failed", error.code);
    return [];
  }
  return (
    (data ?? []) as unknown as {
      id: string;
      org_id: string | null;
      title: string;
      category: string;
      content: string;
      keywords: string[] | null;
      status: KnowledgeRow["status"];
      source: string | null;
      updated_at: string;
    }[]
  ).map((row) => ({
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    category: row.category,
    content: row.content,
    keywords: row.keywords ?? [],
    status: row.status,
    source: row.source,
    updatedAt: row.updated_at,
  }));
}

export async function saveKnowledge(input: {
  id?: string | null;
  title: string;
  category: string;
  content: string;
  keywords: string[];
  status: KnowledgeRow["status"];
  source?: string | null;
  actorId: string;
}): Promise<{ id: string }> {
  const row = {
    title: input.title.slice(0, 160),
    category: input.category.slice(0, 60),
    content: input.content.slice(0, 20000),
    keywords: input.keywords
      .map((word) => word.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 40),
    status: input.status,
    source: input.source?.slice(0, 200) ?? "manual",
    updated_by: input.actorId,
    updated_at: new Date().toISOString(),
    // Global knowledge only: a school article would let one school write another's answers.
    org_id: null,
  };
  if (input.id) {
    const { error } = await admin().from("intelligence_knowledge").update(row).eq("id", input.id);
    if (error) throw new Error("That article couldn't be saved. Please try again.");
    return { id: input.id };
  }
  const { data, error } = await admin()
    .from("intelligence_knowledge")
    .insert({ ...row, created_by: input.actorId })
    .select("id")
    .single();
  if (error) throw new Error("That article couldn't be saved. Please try again.");
  return { id: (data as unknown as { id: string }).id };
}

export async function setKnowledgeStatus(
  id: string,
  status: KnowledgeRow["status"],
): Promise<void> {
  const { error } = await admin()
    .from("intelligence_knowledge")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("That article couldn't be updated.");
}

export async function saveSettings(
  input: Omit<IntelligenceSettings, "supportEmail"> & { supportEmail: string },
  actorId: string,
): Promise<void> {
  const { error } = await admin()
    .from("intelligence_settings")
    .update({
      enabled: input.enabled,
      monthly_budget_gbp: Math.max(0, Math.min(500, input.monthlyBudgetGbp)),
      usd_per_gbp: Math.max(0.5, Math.min(5, input.usdPerGbp)),
      per_school_daily_messages: Math.max(1, Math.min(5000, input.perSchoolDailyMessages)),
      per_user_hourly_messages: Math.max(1, Math.min(500, input.perUserHourlyMessages)),
      max_output_tokens: Math.max(120, Math.min(2000, input.maxOutputTokens)),
      retention_days: Math.max(1, Math.min(730, input.retentionDays)),
      operational_tools: input.operationalTools,
      support_email: input.supportEmail.trim() || null,
      updated_at: new Date().toISOString(),
      updated_by: actorId,
    })
    .eq("id", true);
  if (error) throw new Error("Those settings couldn't be saved.");
}

export async function setSchoolAccess(input: {
  orgId: string;
  enabled: boolean;
  dailyLimit: number | null;
  note?: string | null;
  actorId: string;
}): Promise<void> {
  const { error } = await admin()
    .from("intelligence_school_access")
    .upsert(
      {
        org_id: input.orgId,
        enabled: input.enabled,
        daily_message_limit: input.dailyLimit,
        note: input.note ?? null,
        updated_at: new Date().toISOString(),
        updated_by: input.actorId,
      },
      { onConflict: "org_id" },
    );
  if (error) throw new Error("That school setting couldn't be saved.");
}

export async function setTicketStatus(id: string, status: string): Promise<void> {
  const { error } = await admin()
    .from("intelligence_tickets")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("That ticket couldn't be updated.");
}

export async function resolveQuestion(input: {
  id: string;
  status: "open" | "answered" | "dismissed";
  note?: string | null;
  actorId: string;
}): Promise<void> {
  const { error } = await admin()
    .from("intelligence_questions")
    .update({
      status: input.status,
      note: input.note ?? null,
      resolved_at: input.status === "open" ? null : new Date().toISOString(),
      resolved_by: input.status === "open" ? null : input.actorId,
    })
    .eq("id", input.id);
  if (error) throw new Error("That question couldn't be updated.");
}

/** Deletes messages older than the configured retention window. */
export async function purgeExpiredConversations(retentionDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await admin()
    .from("intelligence_conversations")
    .select("id")
    .lt("last_message_at", cutoff)
    .limit(500);
  const ids = ((data ?? []) as unknown as { id: string }[]).map((row) => row.id);
  if (ids.length === 0) return 0;
  const { error } = await admin().from("intelligence_conversations").delete().in("id", ids);
  return error ? 0 : ids.length;
}

// Server-only persistence for Guard. Load with `await import()`.
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { billingState } from "@/lib/billing";
import { DEFAULT_LIMITS, DEFAULT_MODEL, DEFAULT_PROVIDER, budgetLimitMicros } from "./config";
import type { GuardMessage, IntelligenceSettings } from "./types";
import type { SchoolContext } from "./prompt";

/**
 * Every read and write here runs with the service role and an org id that the
 * server resolved from the signed-in user. No client-supplied org, role or
 * assistant message is ever trusted. RLS still protects direct browser access.
 */
function db(): SupabaseClient {
  return supabaseAdmin as unknown as SupabaseClient;
}

export class GuardUnavailableError extends Error {
  constructor(message = "Guard is being set up. Please try again shortly.") {
    super(message);
    this.name = "GuardUnavailableError";
  }
}

type SettingsRow = {
  enabled: boolean;
  provider: string;
  model: string;
  monthly_budget_gbp: number | string;
  usd_per_gbp: number | string;
  per_school_daily_messages: number;
  per_user_hourly_messages: number;
  max_output_tokens: number;
  retention_days: number;
  operational_tools: boolean;
  support_email: string | null;
};

export const FALLBACK_SUPPORT_EMAIL =
  process.env["INTELLIGENCE_SUPPORT_EMAIL"] || "admin@goguard.ng";

export async function loadSettings(): Promise<IntelligenceSettings> {
  const { data, error } = await db()
    .from("intelligence_settings")
    .select("*")
    .eq("id", true)
    .maybeSingle();
  if (error) {
    console.error("[intelligence] settings unavailable", error.code);
    throw new GuardUnavailableError(
      "Guard is not switched on yet. The GoGuard team needs to finish setup.",
    );
  }
  if (!data) {
    // The row is inserted by the migration; a missing row is a setup problem,
    // not a reason to invent limits.
    throw new GuardUnavailableError("Guard is not switched on yet.");
  }
  const row = data as unknown as SettingsRow;
  return {
    enabled: row.enabled !== false,
    provider: row.provider || DEFAULT_PROVIDER,
    model: row.model || DEFAULT_MODEL,
    monthlyBudgetGbp: Number(row.monthly_budget_gbp) || 5,
    usdPerGbp: Number(row.usd_per_gbp) || 1.35,
    perSchoolDailyMessages: Math.max(
      1,
      row.per_school_daily_messages ?? DEFAULT_LIMITS.perSchoolDaily,
    ),
    perUserHourlyMessages: Math.max(
      1,
      row.per_user_hourly_messages ?? DEFAULT_LIMITS.perUserHourly,
    ),
    maxOutputTokens: Math.min(
      4000,
      Math.max(120, row.max_output_tokens ?? DEFAULT_LIMITS.maxOutputTokens),
    ),
    retentionDays: Math.max(1, row.retention_days ?? DEFAULT_LIMITS.retentionDays),
    operationalTools: row.operational_tools === true,
    supportEmail: row.support_email || FALLBACK_SUPPORT_EMAIL,
  };
}

export type SchoolAccess = { enabled: boolean; dailyLimit: number | null };

export async function loadSchoolAccess(orgId: string): Promise<SchoolAccess> {
  const { data, error } = await db()
    .from("intelligence_school_access")
    .select("enabled,daily_message_limit")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) {
    console.error("[intelligence] school access unavailable", error.code);
    return { enabled: true, dailyLimit: null };
  }
  if (!data) return { enabled: true, dailyLimit: null };
  const row = data as unknown as { enabled: boolean; daily_message_limit: number | null };
  return { enabled: row.enabled !== false, dailyLimit: row.daily_message_limit ?? null };
}

/** Safe, aggregate facts for the system prompt. Never pupil names or contacts. */
export async function loadSchoolContext(
  orgId: string,
  supportEmail: string,
): Promise<SchoolContext | null> {
  try {
    const { countOrgFleet, loadSubscription } = await import("@/lib/pricing.server");
    const admin = db();
    const [orgResult, sub, fleet] = await Promise.all([
      admin
        .from("organizations")
        .select("name,plan,paid_until,trial_ends_at")
        .eq("id", orgId)
        .maybeSingle(),
      loadSubscription(admin as never, orgId),
      countOrgFleet(admin as never, orgId),
    ]);
    const org = orgResult.data as unknown as {
      name: string;
      plan: string;
      paid_until: string | null;
      trial_ends_at: string | null;
    } | null;
    if (!org) return null;
    const state = billingState(
      {
        plan: org.plan,
        trial_ends_at: org.trial_ends_at,
        paid_until: org.paid_until,
      },
      new Date(),
    );
    return {
      name: org.name,
      plan: sub?.plan ?? org.plan ?? "basic",
      subscriptionStatus: sub?.status ?? null,
      paidUntil: sub?.current_period_end ?? org.paid_until ?? null,
      trialEndsAt: org.trial_ends_at ?? null,
      pupilsActive: fleet.pupilsActive,
      busesTotal: fleet.busesTotal,
      branches: fleet.branches,
      multiBranch: fleet.branches > 1 || (sub?.plan ?? org.plan) === "pro",
      canSendEmails: state.canSendEmails,
      supportEmail,
    };
  } catch (error) {
    console.error(
      "[intelligence] facts unavailable",
      error instanceof Error ? error.name : "error",
    );
    return null;
  }
}

export type ConversationRow = {
  id: string;
  title: string;
  summary: string | null;
  message_count: number;
  last_message_at: string;
  branch_id: string | null;
};

export async function findConversation(
  id: string,
  userId: string,
  orgId: string,
): Promise<ConversationRow | null> {
  const { data, error } = await db()
    .from("intelligence_conversations")
    .select("id,title,summary,message_count,last_message_at,branch_id")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) throw new GuardUnavailableError();
  return (data as unknown as ConversationRow | null) ?? null;
}

export async function createConversation(input: {
  orgId: string;
  userId: string;
  branchId: string | null;
  title: string;
}): Promise<ConversationRow> {
  const { data, error } = await db()
    .from("intelligence_conversations")
    .insert({
      org_id: input.orgId,
      user_id: input.userId,
      branch_id: input.branchId,
      title: input.title.slice(0, 80) || "New conversation",
    })
    .select("id,title,summary,message_count,last_message_at,branch_id")
    .single();
  if (error || !data) throw new GuardUnavailableError("Guard could not start a conversation.");
  return data as unknown as ConversationRow;
}

export type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  page_context: string | null;
};

/** The last turns, server-side. The browser never supplies this history. */
export async function loadHistory(conversationId: string, limit = 16): Promise<StoredMessage[]> {
  const { data, error } = await db()
    .from("intelligence_messages")
    .select("id,role,content,created_at,page_context")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return ((data ?? []) as unknown as StoredMessage[]).reverse();
}

export type InsertedMessage = { id: string; created_at: string };

export async function appendMessage(input: {
  conversationId: string;
  orgId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  pageContext?: string | null;
  clientMessageId?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  latencyMs?: number | null;
  model?: string | null;
}): Promise<InsertedMessage | null> {
  const { data, error } = await db()
    .from("intelligence_messages")
    .insert({
      conversation_id: input.conversationId,
      org_id: input.orgId,
      user_id: input.userId,
      role: input.role,
      content: input.content.slice(0, 12000),
      page_context: input.pageContext ?? null,
      client_message_id: input.clientMessageId ?? null,
      prompt_tokens: input.promptTokens ?? null,
      completion_tokens: input.completionTokens ?? null,
      latency_ms: input.latencyMs ?? null,
      model: input.model ?? null,
    })
    .select("id,created_at")
    .single();
  if (error) {
    // 23505 is the duplicate-send guard, which is a normal outcome for a double tap.
    if (error.code === "23505") return null;
    console.error("[intelligence] message insert failed", error.code);
    throw new GuardUnavailableError("Guard could not save that message.");
  }
  return data as unknown as InsertedMessage;
}

export async function touchConversation(input: {
  conversationId: string;
  messageCount: number;
  summary?: string | null;
  title?: string | null;
}): Promise<void> {
  const update: Record<string, unknown> = {
    message_count: input.messageCount,
    last_message_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (input.summary !== undefined) update["summary"] = input.summary;
  if (input.title) update["title"] = input.title.slice(0, 80);
  await db().from("intelligence_conversations").update(update).eq("id", input.conversationId);
}

export async function lastUserMessage(conversationId: string): Promise<StoredMessage | null> {
  const { data } = await db()
    .from("intelligence_messages")
    .select("id,role,content,created_at,page_context")
    .eq("conversation_id", conversationId)
    .eq("role", "user")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as unknown as StoredMessage | null) ?? null;
}

export async function dropTrailingAssistant(conversationId: string): Promise<void> {
  const { data } = await db()
    .from("intelligence_messages")
    .select("id,role")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = data as unknown as { id: string; role: string } | null;
  if (row?.role === "assistant") await db().from("intelligence_messages").delete().eq("id", row.id);
}

export async function messagesInLastHour(
  userId: string,
): Promise<{ count: number; lastAt: string | null }> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data, error } = await db()
    .from("intelligence_messages")
    .select("created_at")
    .eq("user_id", userId)
    .eq("role", "user")
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (error) return { count: 0, lastAt: null };
  const rows = (data ?? []) as unknown as { created_at: string }[];
  return { count: rows.length, lastAt: rows[0]?.created_at ?? null };
}

export async function orgRequestsToday(orgId: string): Promise<number> {
  const { data, error } = await db()
    .from("intelligence_usage")
    .select("requests")
    .eq("org_id", orgId)
    .eq("day", new Date().toISOString().slice(0, 10));
  if (error) return 0;
  const rows = (data ?? []) as unknown as { requests: number }[];
  return rows.reduce((sum, row) => sum + (row.requests ?? 0), 0);
}

export async function reserveBudget(
  settings: IntelligenceSettings,
  estimateMicros: number,
): Promise<{ allowed: boolean; remaining: number }> {
  const limit = budgetLimitMicros(settings.monthlyBudgetGbp, settings.usdPerGbp);
  const { data, error } = await db().rpc("intelligence_reserve_budget", {
    _limit_micros: limit,
    _estimate_micros: Math.max(0, Math.round(estimateMicros)),
  });
  if (error) {
    console.error("[intelligence] budget reservation failed", error.code);
    // Fail closed: an unreadable budget must not allow unlimited spend.
    return { allowed: false, remaining: 0 };
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    allowed: boolean;
    remaining_micros: number;
  } | null;
  return {
    allowed: row?.allowed === true,
    remaining: Number(row?.remaining_micros ?? 0),
  };
}

export async function settleBudget(reservedMicros: number, actualMicros: number): Promise<void> {
  const { error } = await db().rpc("intelligence_settle_budget", {
    _reserved_micros: Math.max(0, Math.round(reservedMicros)),
    _actual_micros: Math.max(0, Math.round(actualMicros)),
  });
  if (error) console.error("[intelligence] budget settlement failed", error.code);
}

export async function recordUsage(input: {
  orgId: string;
  userId: string;
  promptTokens: number;
  completionTokens: number;
  costMicros: number;
}): Promise<void> {
  const { error } = await db().rpc("intelligence_record_usage", {
    _org_id: input.orgId,
    _user_id: input.userId,
    _prompt_tokens: Math.max(0, Math.round(input.promptTokens)),
    _completion_tokens: Math.max(0, Math.round(input.completionTokens)),
    _cost_micros: Math.max(0, Math.round(input.costMicros)),
  });
  if (error) console.error("[intelligence] usage record failed", error.code);
}

/** A short, server-built digest so long chats do not resend every turn. */
export function buildSummary(messages: StoredMessage[]): string | null {
  const userTurns = messages.filter((m) => m.role === "user").map((m) => m.content.trim());
  if (userTurns.length < 8) return null;
  return userTurns
    .slice(0, 8)
    .map((text) => text.replace(/\s+/g, " ").slice(0, 90))
    .join(" | ")
    .slice(0, 600);
}

export async function recordEvent(input: {
  orgId: string | null;
  level: "info" | "warn" | "error";
  code: string;
  message?: string;
}): Promise<void> {
  try {
    await db()
      .from("intelligence_events")
      .insert({
        org_id: input.orgId,
        level: input.level,
        code: input.code.slice(0, 80),
        // Redacted, short, and never a stack trace.
        message: input.message?.replace(/[\w.+-]+@[\w.-]+/g, "[email]").slice(0, 300) ?? null,
      });
  } catch {
    // Monitoring must never break a chat.
  }
}

export async function loadPublishedKnowledge(orgId: string) {
  const { data, error } = await db()
    .from("intelligence_knowledge")
    .select("id,title,category,content,keywords,org_id,status")
    .eq("status", "published")
    .or(`org_id.is.null,org_id.eq.${orgId}`)
    .limit(200);
  if (error) return [];
  return (data ?? []) as unknown as {
    id: string;
    title: string;
    category: string;
    content: string;
    keywords: string[] | null;
    org_id: string | null;
  }[];
}

export async function listConversations(
  userId: string,
  orgId: string,
): Promise<GuardMessageConversation[]> {
  const { data, error } = await db()
    .from("intelligence_conversations")
    .select("id,title,message_count,last_message_at")
    .eq("user_id", userId)
    .eq("org_id", orgId)
    .order("last_message_at", { ascending: false })
    .limit(40);
  if (error) return [];
  return (
    (data ?? []) as unknown as {
      id: string;
      title: string;
      message_count: number;
      last_message_at: string;
    }[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    preview: row.title,
    messageCount: row.message_count,
    updatedAt: row.last_message_at,
  }));
}

type GuardMessageConversation = import("./types").GuardConversation;

export async function deleteConversation(id: string, userId: string, orgId: string): Promise<void> {
  // The org and user filters are part of the delete, not a prior check.
  const { error } = await db()
    .from("intelligence_conversations")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .eq("org_id", orgId);
  if (error) throw new GuardUnavailableError("That conversation couldn't be deleted.");
}

export async function deleteAllConversations(userId: string, orgId: string): Promise<number> {
  const { data, error } = await db()
    .from("intelligence_conversations")
    .delete()
    .eq("user_id", userId)
    .eq("org_id", orgId)
    .select("id");
  if (error) throw new GuardUnavailableError("Those conversations couldn't be deleted.");
  return (data ?? []).length;
}

export async function recordFeedback(input: {
  orgId: string;
  userId: string;
  conversationId: string;
  messageId: string | null;
  rating: 1 | -1;
  note: string | null;
}): Promise<void> {
  // Only a message from this conversation and school may be rated, so a forged
  // id cannot label another school's answer.
  let messageId: string | null = null;
  if (input.messageId) {
    const { data } = await db()
      .from("intelligence_messages")
      .select("id")
      .eq("id", input.messageId)
      .eq("conversation_id", input.conversationId)
      .eq("org_id", input.orgId)
      .maybeSingle();
    messageId = (data as unknown as { id: string } | null)?.id ?? null;
  }
  const { error } = await db().from("intelligence_feedback").insert({
    org_id: input.orgId,
    user_id: input.userId,
    conversation_id: input.conversationId,
    message_id: messageId,
    rating: input.rating,
    note: input.note,
  });
  if (error) console.error("[intelligence] feedback failed", error.code);
}

/**
 * A question with no direct knowledge match is kept for the content team. Only
 * one open row per school and question, so repeated asks do not flood the list.
 */
export async function logUnanswered(input: {
  orgId: string;
  userId: string;
  conversationId: string;
  question: string;
}): Promise<void> {
  try {
    const question = input.question.replace(/\s+/g, " ").trim().slice(0, 500);
    if (question.length < 8) return;
    const { data } = await db()
      .from("intelligence_questions")
      .select("id")
      .eq("org_id", input.orgId)
      .eq("status", "open")
      .eq("question", question)
      .limit(1);
    if (data && data.length > 0) return;
    await db().from("intelligence_questions").insert({
      org_id: input.orgId,
      user_id: input.userId,
      conversation_id: input.conversationId,
      question,
    });
  } catch {
    // Never block an answer on content analytics.
  }
}

export function toGuardMessages(rows: StoredMessage[]): GuardMessage[] {
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    pageContext: row.page_context,
  }));
}

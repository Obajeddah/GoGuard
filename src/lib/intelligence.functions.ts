import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type {
  GuardConversation,
  GuardMessage,
  GuardTicket,
  IntelligenceOverview,
  KnowledgeRow,
} from "@/lib/intelligence/types";

/**
 * Server functions for Guard.
 *
 * Every handler re-checks the caller on the server: the school comes from the
 * caller's profile, never from the request. The streaming route has its own
 * equivalent checks, because a server function cannot stream.
 */

const emailFrom = (claims: unknown) => (claims as { email?: string } | null)?.email ?? "";

async function guardAccess(userId: string, claims: unknown) {
  const { resolveGuardAccess } = await import("@/lib/intelligence/access.server");
  const result = await resolveGuardAccess(userId, emailFrom(claims));
  if (!result.ok) throw new Error(result.message);
  return result.access;
}

async function superAdmin(context: {
  supabase: Parameters<typeof import("@/lib/super-admin.server").requireSuperAdmin>[0];
  userId: string;
  claims: unknown;
}) {
  const { requireSuperAdmin } = await import("@/lib/super-admin.server");
  return requireSuperAdmin(context.supabase, context.userId, context.claims);
}

export const getGuardAvailability = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const access = await guardAccess(context.userId, context.claims);
      return {
        available: true as const,
        school: access.orgName,
        isSuperAdmin: access.isSuperAdmin,
        budgetGbp: access.settings.monthlyBudgetGbp,
      };
    } catch (error) {
      return {
        available: false as const,
        reason: error instanceof Error ? error.message : "Guard isn't available right now.",
      };
    }
  });

export const listGuardConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GuardConversation[]> => {
    const access = await guardAccess(context.userId, context.claims);
    const { listConversations } = await import("@/lib/intelligence/store.server");
    return listConversations(access.userId, access.orgId);
  });

export const getGuardConversation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(
    async ({ data, context }): Promise<{ id: string; title: string; messages: GuardMessage[] }> => {
      const access = await guardAccess(context.userId, context.claims);
      const { findConversation, loadHistory, toGuardMessages } =
        await import("@/lib/intelligence/store.server");
      const conversation = await findConversation(data.id, access.userId, access.orgId);
      if (!conversation) throw new Error("That conversation isn't available. Start a new one.");
      const messages = await loadHistory(conversation.id, 200);
      return {
        id: conversation.id,
        title: conversation.title,
        messages: toGuardMessages(messages),
      };
    },
  );

export const deleteGuardConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const access = await guardAccess(context.userId, context.claims);
    const { deleteConversation } = await import("@/lib/intelligence/store.server");
    await deleteConversation(data.id, access.userId, access.orgId);
    return { deleted: true as const };
  });

export const clearGuardConversations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const access = await guardAccess(context.userId, context.claims);
    const { deleteAllConversations } = await import("@/lib/intelligence/store.server");
    const removed = await deleteAllConversations(access.userId, access.orgId);
    return { removed };
  });

export const sendGuardFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        conversationId: z.string().uuid(),
        messageId: z.string().uuid().nullish(),
        rating: z.union([z.literal(1), z.literal(-1)]),
        note: z.string().trim().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const access = await guardAccess(context.userId, context.claims);
    const { findConversation, recordFeedback } = await import("@/lib/intelligence/store.server");
    const conversation = await findConversation(data.conversationId, access.userId, access.orgId);
    if (!conversation) throw new Error("That conversation isn't available.");
    await recordFeedback({
      orgId: access.orgId,
      userId: access.userId,
      conversationId: conversation.id,
      messageId: data.messageId ?? null,
      rating: data.rating,
      note: data.note ?? null,
    });
    return { saved: true as const };
  });

export const createGuardTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        category: z.string().trim().min(2).max(60),
        summary: z.string().trim().min(10, "Describe the issue in a sentence or two.").max(4000),
        priority: z.enum(["low", "normal", "high", "urgent"]),
        conversationId: z.string().uuid().nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<GuardTicket> => {
    const access = await guardAccess(context.userId, context.claims);
    if (data.conversationId) {
      const { findConversation } = await import("@/lib/intelligence/store.server");
      const conversation = await findConversation(data.conversationId, access.userId, access.orgId);
      if (!conversation) throw new Error("That conversation isn't available.");
    }
    const { createSupportTicket } = await import("@/lib/intelligence/ticket.server");
    return createSupportTicket(access, {
      category: data.category,
      summary: data.summary,
      priority: data.priority,
    });
  });

/* --------------------------- super administrator --------------------------- */

export const getIntelligenceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<IntelligenceOverview> => {
    await superAdmin(context);
    const { loadOverview } = await import("@/lib/intelligence/admin.server");
    return loadOverview();
  });

export const listIntelligenceKnowledge = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<KnowledgeRow[]> => {
    await superAdmin(context);
    const { listKnowledge } = await import("@/lib/intelligence/admin.server");
    return listKnowledge();
  });

export const saveIntelligenceKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().nullish(),
        title: z.string().trim().min(3).max(160),
        category: z.string().trim().min(2).max(60),
        content: z.string().trim().min(20).max(20000),
        keywords: z.array(z.string().trim().max(40)).max(40).default([]),
        status: z.enum(["draft", "published", "archived"]),
        source: z.string().trim().max(200).nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { saveKnowledge } = await import("@/lib/intelligence/admin.server");
    return saveKnowledge({
      id: data.id ?? null,
      title: data.title,
      category: data.category,
      content: data.content,
      keywords: data.keywords,
      status: data.status,
      source: data.source ?? null,
      actorId: context.userId,
    });
  });

export const setIntelligenceKnowledgeStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["draft", "published", "archived"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { setKnowledgeStatus } = await import("@/lib/intelligence/admin.server");
    await setKnowledgeStatus(data.id, data.status);
    return { saved: true as const };
  });

export const saveIntelligenceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        monthlyBudgetGbp: z.number().min(0).max(500),
        usdPerGbp: z.number().min(0.5).max(5),
        perSchoolDailyMessages: z.number().int().min(1).max(5000),
        perUserHourlyMessages: z.number().int().min(1).max(500),
        maxOutputTokens: z.number().int().min(120).max(2000),
        retentionDays: z.number().int().min(1).max(730),
        operationalTools: z.boolean(),
        supportEmail: z.string().trim().email().max(200),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { saveSettings } = await import("@/lib/intelligence/admin.server");
    const settings = await import("@/lib/intelligence/store.server").then((m) => m.loadSettings());
    await saveSettings(
      {
        ...data,
        provider: settings.provider,
        model: settings.model,
      },
      context.userId,
    );
    return { saved: true as const };
  });

export const setIntelligenceSchoolAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        enabled: z.boolean(),
        dailyLimit: z.number().int().min(1).max(5000).nullable(),
        note: z.string().trim().max(300).nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { setSchoolAccess } = await import("@/lib/intelligence/admin.server");
    await setSchoolAccess({
      orgId: data.orgId,
      enabled: data.enabled,
      dailyLimit: data.dailyLimit,
      note: data.note ?? null,
      actorId: context.userId,
    });
    return { saved: true as const };
  });

export const setIntelligenceTicketStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["open", "acknowledged", "closed"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { setTicketStatus } = await import("@/lib/intelligence/admin.server");
    await setTicketStatus(data.id, data.status);
    return { saved: true as const };
  });

export const resolveIntelligenceQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["open", "answered", "dismissed"]),
        note: z.string().trim().max(1000).nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await superAdmin(context);
    const { resolveQuestion } = await import("@/lib/intelligence/admin.server");
    await resolveQuestion({
      id: data.id,
      status: data.status,
      note: data.note ?? null,
      actorId: context.userId,
    });
    return { saved: true as const };
  });

export const purgeIntelligenceHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await superAdmin(context);
    const [{ purgeExpiredConversations }, { loadSettings }] = await Promise.all([
      import("@/lib/intelligence/admin.server"),
      import("@/lib/intelligence/store.server"),
    ]);
    const settings = await loadSettings();
    const removed = await purgeExpiredConversations(settings.retentionDays);
    return { removed };
  });

// Server-only: the streaming chat pipeline behind /api/intelligence/stream.
import { z } from "zod";

import { costMicros, DEFAULT_LIMITS, estimateTokens } from "./config";
import { deterministicAnswer } from "./deterministic";
import {
  NAV_ROUTES,
  hasKnowledgeMatch,
  retrieveKnowledge,
  type KnowledgeArticle,
} from "./knowledge";
import { buildSystemInstruction, type SchoolContext } from "./prompt";
import {
  ProviderError,
  activeProvider,
  modelId,
  providerConfigured,
  type ChatTurn,
} from "./provider.server";
import {
  GuardUnavailableError,
  appendMessage,
  buildSummary,
  createConversation,
  dropTrailingAssistant,
  findConversation,
  lastUserMessage,
  loadHistory,
  loadPublishedKnowledge,
  logUnanswered,
  loadSchoolContext,
  loadSchoolAccess,
  messagesInLastHour,
  orgRequestsToday,
  recordEvent,
  recordUsage,
  reserveBudget,
  settleBudget,
  touchConversation,
} from "./store.server";
import { isSameOrigin, resolveGuardAccess, userFromBearer } from "./access.server";

const encoder = new TextEncoder();

const inputSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  conversationId: z.string().uuid().nullish(),
  clientMessageId: z.string().max(64).nullish(),
  pagePath: z
    .string()
    .max(200)
    .regex(/^[\w/#?=&.-]*$/, "Invalid path")
    .nullish(),
  regenerate: z.boolean().optional(),
});

function frame(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function jsonError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: message, code }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function titleFrom(message: string): string {
  const clean = message.replace(/\s+/g, " ").trim();
  if (clean.length <= 58) return clean || "New conversation";
  return `${clean.slice(0, 55).replace(/[,.;:\s]+\S*$/, "")}...`;
}

/** Buttons offered with an answer. Only routes that exist. */
function suggestionsFor(path: string | null | undefined, articles: KnowledgeArticle[]) {
  const routes = new Map<string, { label: string; to: string }>();
  for (const article of articles) {
    if (article.route) routes.set(article.route.to, article.route);
  }
  if (path) {
    const near = NAV_ROUTES.find(
      (route) => path.startsWith(route.path) && route.path !== "/dashboard",
    );
    if (near) routes.set(near.to, { label: near.label, to: near.to });
  }
  if (routes.size === 0) {
    const fallback = NAV_ROUTES.find((route) => route.to === "/settings");
    if (fallback) routes.set(fallback.to, { label: fallback.label, to: fallback.to });
  }
  return [...routes.values()].slice(0, 2);
}

function retryable(error: unknown): boolean {
  if (!(error instanceof ProviderError)) return true;
  if (!error.status) return error.code !== "empty_reply" && error.code !== "not_configured";
  return error.status === 429 || error.status >= 500;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function guardStream(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, "origin", "That request was blocked.");

  // Authentication comes before any configuration detail, so an anonymous
  // request cannot probe whether a provider key is present.
  const user = await userFromBearer(request);
  if (!user) return jsonError(401, "unauthenticated", "Please sign in again to use Guard.");

  let body: z.infer<typeof inputSchema>;
  try {
    body = inputSchema.parse(await request.json());
  } catch {
    return jsonError(400, "invalid", "Send a question between 1 and 1500 characters.");
  }

  const allowed = await resolveGuardAccess(user.id, user.email);
  if (!allowed.ok) return jsonError(allowed.status, allowed.code, allowed.message);
  const { access } = allowed;
  const settings = access.settings;

  if (!providerConfigured())
    return jsonError(
      503,
      "not_configured",
      "Guard isn't connected to its AI provider yet. Email admin@goguard.ng and we'll finish setup. Every other part of GoGuard works normally.",
    );

  try {
    const [perUser, perDay, schoolAccess] = await Promise.all([
      messagesInLastHour(access.userId),
      orgRequestsToday(access.orgId),
      loadSchoolAccess(access.orgId),
    ]);

    if (perUser.count >= settings.perUserHourlyMessages)
      return jsonError(
        429,
        "rate_user",
        "You've asked a lot of questions in the last hour. Please try again shortly, or create a support ticket.",
      );
    const dailyLimit = schoolAccess.dailyLimit ?? settings.perSchoolDailyMessages;
    if (perDay >= dailyLimit)
      return jsonError(
        429,
        "rate_school",
        "Your school has reached today's Guard limit. It resets tomorrow, and you can create a support ticket now.",
      );
    if (
      !body.regenerate &&
      perUser.lastAt &&
      Date.now() - new Date(perUser.lastAt).getTime() < DEFAULT_LIMITS.duplicateWindowMs
    ) {
      return jsonError(
        429,
        "duplicate",
        "That message was just sent. Give Guard a moment to answer.",
      );
    }

    const conversation = body.conversationId
      ? await findConversation(body.conversationId, access.userId, access.orgId)
      : await createConversation({
          orgId: access.orgId,
          userId: access.userId,
          branchId: access.branchId,
          title: titleFrom(body.message),
        });
    if (!conversation)
      return jsonError(404, "conversation", "That conversation isn't available. Start a new one.");

    let question = body.message;
    let userMessageId: string | null = null;

    if (body.regenerate) {
      const previous = await lastUserMessage(conversation.id);
      if (!previous) return jsonError(400, "nothing_to_retry", "There's no question to retry yet.");
      question = previous.content;
      userMessageId = previous.id;
      await dropTrailingAssistant(conversation.id);
    } else {
      const inserted = await appendMessage({
        conversationId: conversation.id,
        orgId: access.orgId,
        userId: access.userId,
        role: "user",
        content: question,
        pageContext: body.pagePath ?? null,
        clientMessageId: body.clientMessageId ?? null,
      });
      if (!inserted)
        return jsonError(409, "duplicate", "That message was already sent. Guard is answering it.");
      userMessageId = inserted.id;
    }

    const [storedKnowledge, history, school] = await Promise.all([
      loadPublishedKnowledge(access.orgId),
      loadHistory(conversation.id, 16),
      loadSchoolContext(access.orgId, settings.supportEmail),
    ]);

    const extraArticles: KnowledgeArticle[] = storedKnowledge.map((row) => ({
      id: `db-${row.id}`,
      title: row.title,
      category: row.category,
      content: row.content,
      keywords: row.keywords ?? [],
    }));
    const page = body.pagePath ?? null;
    const articles = retrieveKnowledge(question, {
      extra: extraArticles,
      ...(page ? { page } : {}),
      limit: 3,
    });
    const system = buildSystemInstruction({
      school,
      pagePath: page,
      articles,
      isSuperAdmin: access.isSuperAdmin,
      operationalTools: settings.operationalTools,
    });

    const turns: ChatTurn[] = history
      .filter((row) => row.content.trim().length > 0)
      .map((row) => ({ role: row.role, content: row.content }));
    // The newest user message may already be in history; avoid sending it twice.
    if (turns.at(-1)?.role === "user" && turns.at(-1)?.content === question) turns.pop();
    if (body.regenerate) {
      // A retry replaces the previous assistant answer, which may still be in history.
      while (turns.at(-1)?.role === "assistant") turns.pop();
    }

    // Cost follows the model that is actually running, not a value stored in the
    // dashboard that an environment override could make stale.
    const activeModel = modelId();
    const promptTokensEstimate =
      estimateTokens(system) +
      turns.reduce((sum, turn) => sum + estimateTokens(turn.content), 0) +
      estimateTokens(question) +
      60;
    const reserved = costMicros(promptTokensEstimate, settings.maxOutputTokens, activeModel);
    const budget = await reserveBudget(settings, reserved);
    if (!budget.allowed) {
      await recordEvent({
        orgId: access.orgId,
        level: "warn",
        code: "budget_exhausted",
        message: "Monthly Guard budget reached.",
      });
      return jsonError(
        402,
        "budget",
        "Guard has reached its monthly usage limit, so it is paused until the budget resets. Email admin@goguard.ng and the team will help you directly.",
      );
    }

    if (!hasKnowledgeMatch(question, extraArticles)) {
      // No approved article covers this, so it is worth a human review even if
      // Guard gives a sensible answer.
      await logUnanswered({
        orgId: access.orgId,
        userId: access.userId,
        conversationId: conversation.id,
        question,
      });
    }

    const quick = deterministicAnswer(question, school);
    if (quick) {
      const inserted = await appendMessage({
        conversationId: conversation.id,
        orgId: access.orgId,
        userId: access.userId,
        role: "assistant",
        content: quick.text,
        model: "deterministic",
      });
      await touchConversation({
        conversationId: conversation.id,
        messageCount: conversation.message_count + 2,
      });
      await settleBudget(reserved, 0);
      await recordUsage({
        orgId: access.orgId,
        userId: access.userId,
        promptTokens: 0,
        completionTokens: 0,
        costMicros: 0,
      });
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            frame("meta", {
              conversationId: conversation.id,
              userMessageId,
              assistantMessageId: inserted?.id ?? null,
              title: conversation.title,
            }),
          );
          controller.enqueue(frame("delta", { text: quick.text }));
          controller.enqueue(
            frame("done", {
              assistantMessageId: inserted?.id ?? null,
              suggestions: suggestionsFor(page, articles),
              deterministic: true,
            }),
          );
          controller.close();
        },
      });
      return streamResponse(stream);
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const send = (event: string, data: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(frame(event, data));
          } catch {
            closed = true;
          }
        };

        send("meta", {
          conversationId: conversation.id,
          userMessageId,
          assistantMessageId: null,
          title: conversation.title,
        });

        const heartbeat = setInterval(() => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(": ping\n\n"));
          } catch {
            closed = true;
          }
        }, 15_000);

        const started = Date.now();
        let text = "";
        let usage = { inputTokens: 0, outputTokens: 0 };
        let settled = false;

        const finish = async (outcome: "done" | "partial" | "failed", error?: unknown) => {
          if (settled) return;
          settled = true;
          clearInterval(heartbeat);
          const promptTokens = usage.inputTokens || promptTokensEstimate;
          const outputTokens = usage.outputTokens || estimateTokens(text);
          const cost = text ? costMicros(promptTokens, outputTokens, activeModel) : 0;
          const latency = Date.now() - started;

          if (text.trim()) {
            const inserted = await appendMessage({
              conversationId: conversation.id,
              orgId: access.orgId,
              userId: access.userId,
              role: "assistant",
              content: outcome === "done" ? text : `${text}\n\n[Answer stopped]`,
              promptTokens,
              completionTokens: outputTokens,
              latencyMs: latency,
              model: activeModel,
            }).catch(() => null);
            const summary = buildSummary(await loadHistory(conversation.id, 20));
            await touchConversation({
              conversationId: conversation.id,
              messageCount: conversation.message_count + 2,
              summary,
            });
            await recordUsage({
              orgId: access.orgId,
              userId: access.userId,
              promptTokens,
              completionTokens: outputTokens,
              costMicros: cost,
            });
            await settleBudget(reserved, cost);
            if (outcome === "done") {
              send("done", {
                assistantMessageId: inserted?.id ?? null,
                suggestions: suggestionsFor(page, articles),
                latencyMs: latency,
              });
            }
          } else {
            await settleBudget(reserved, 0);
            await recordUsage({
              orgId: access.orgId,
              userId: access.userId,
              promptTokens,
              completionTokens: 0,
              costMicros: 0,
            });
          }

          if (outcome === "failed") {
            const reason = error instanceof Error ? error.message : "unknown";
            await recordEvent({
              orgId: access.orgId,
              level: "error",
              code: error instanceof ProviderError ? error.code : "chat_failed",
              message: reason,
            });
            send("error", {
              code: error instanceof ProviderError ? error.code : "failed",
              message:
                error instanceof ProviderError
                  ? error.message
                  : "Guard couldn't finish that answer. Check your connection and try again.",
              retryable: true,
            });
          }
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              /* already closed by the client */
            }
          }
        };

        const timeout = AbortSignal.timeout(45_000);
        const signal = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal })
          .any
          ? (AbortSignal as unknown as { any: (signals: AbortSignal[]) => AbortSignal }).any([
              request.signal,
              timeout,
            ])
          : request.signal;

        try {
          const provider = activeProvider();
          let attempt = 0;
          for (;;) {
            try {
              for await (const chunk of provider.stream({
                system,
                messages: [...turns, { role: "user", content: question }],
                signal,
                maxOutputTokens: settings.maxOutputTokens,
              })) {
                if (chunk.type === "text") {
                  text += chunk.text;
                  send("delta", { text: chunk.text });
                } else {
                  usage = chunk.usage;
                }
              }
              break;
            } catch (error) {
              if (text.length > 0 || attempt >= 1 || !retryable(error)) throw error;
              attempt += 1;
              await sleep(700);
            }
          }
          await finish("done");
        } catch (error) {
          if (request.signal.aborted) {
            await finish("partial");
          } else {
            await finish("failed", error);
          }
        }
      },
      cancel() {
        // The client pressed Stop or closed the panel. The request signal aborts
        // the provider; `finish` saves whatever was already produced.
      },
    });

    return streamResponse(stream);
  } catch (error) {
    if (error instanceof GuardUnavailableError) return jsonError(503, "unavailable", error.message);
    console.error("[intelligence] chat failed", error instanceof Error ? error.name : "error");
    return jsonError(500, "failed", "Guard couldn't start that answer. Please try again.");
  }
}

function streamResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

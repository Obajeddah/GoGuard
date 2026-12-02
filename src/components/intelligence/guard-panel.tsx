import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  History,
  LifeBuoy,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { GUARD_DISCLOSURE, GUARD_GREETING } from "@/lib/intelligence/prompt";
import { suggestedQuestions } from "@/lib/intelligence/knowledge";
import type {
  GuardConversation,
  GuardMessage,
  GuardSuggestion,
  GuardTicket,
} from "@/lib/intelligence/types";
import {
  clearGuardConversations,
  createGuardTicket,
  deleteGuardConversation,
  getGuardAvailability,
  getGuardConversation,
  listGuardConversations,
  sendGuardFeedback,
} from "@/lib/intelligence.functions";
import { GuardOrb, GuardThinking } from "./guard-orb";
import { GuardText } from "./guard-text";
import { formatRelative } from "@/lib/intelligence/format";
import { Button } from "@/components/ui/button";

type UiMessage = GuardMessage & {
  key: string;
  streaming?: boolean | undefined;
  error?: string | undefined;
};
type View = "chat" | "history" | "ticket";

const TICKET_CATEGORIES = [
  "Billing and payments",
  "Fleet and buses",
  "Gate and scanner",
  "Attendance and reports",
  "Pupils and parents",
  "Account and access",
  "Other",
];

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Reads Guard's SSE response and hands each event to the caller. */
async function readEvents(
  response: Response,
  onEvent: (event: string, payload: Record<string, unknown>) => void,
): Promise<void> {
  if (!response.body) throw new Error("Guard couldn't answer that. Please try again.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      if (!block.trim() || block.trimStart().startsWith(":")) continue;
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length === 0) continue;
      try {
        onEvent(event, JSON.parse(data.join("\n")) as Record<string, unknown>);
      } catch {
        // A partial or unknown frame is ignored; the stream continues.
      }
    }
  }
}

export function GuardPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const availability = useServerFn(getGuardAvailability);
  const listConversations = useServerFn(listGuardConversations);
  const loadConversation = useServerFn(getGuardConversation);
  const removeConversation = useServerFn(deleteGuardConversation);
  const clearConversations = useServerFn(clearGuardConversations);
  const feedback = useServerFn(sendGuardFeedback);
  const fileTicket = useServerFn(createGuardTicket);

  const [ready, setReady] = useState<"checking" | "yes" | "no">("checking");
  const [reason, setReason] = useState("");
  const [view, setView] = useState<View>("chat");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationTitle, setConversationTitle] = useState("New conversation");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [suggestions, setSuggestions] = useState<GuardSuggestion[]>([]);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<GuardConversation[] | null>(null);
  const [rating, setRating] = useState<Record<string, 1 | -1>>({});
  const [ticket, setTicket] = useState<GuardTicket | null>(null);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketForm, setTicketForm] = useState({
    category: TICKET_CATEGORIES[0]!,
    priority: "normal" as "low" | "normal" | "high" | "urgent",
    summary: "",
  });

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const startedRef = useRef(false);

  const starters = useMemo(() => suggestedQuestions(path), [path]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [open, view]);

  useEffect(() => {
    if (!open || startedRef.current) return;
    startedRef.current = true;
    void availability()
      .then((result) => {
        if (result.available) setReady("yes");
        else {
          setReady("no");
          setReason(result.reason);
        }
      })
      .catch(() => {
        setReady("no");
        setReason("Guard couldn't start. Check your connection and try again.");
      });
  }, [open, availability]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || typeof window === "undefined" || window.innerWidth >= 640) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: pending ? "auto" : "smooth" });
  }, [messages, pending]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function patch(key: string, update: Partial<UiMessage>) {
    setMessages((rows) => rows.map((row) => (row.key === key ? { ...row, ...update } : row)));
  }

  /** Opens the SSE request and updates one assistant placeholder as text arrives. */
  async function run(input: {
    question: string;
    assistantKey: string;
    regenerate: boolean;
  }): Promise<void> {
    const controller = new AbortController();
    abortRef.current = controller;
    setPending(true);
    setError("");
    setSuggestions([]);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error("Please sign in again to use Guard.");

      const response = await fetch("/api/intelligence/stream", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          message: input.question,
          conversationId,
          clientMessageId: newKey(),
          pagePath: path,
          regenerate: input.regenerate,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Guard couldn't answer that. Please try again.");
      }

      await readEvents(response, (event, payload) => {
        if (event === "meta") {
          if (typeof payload["conversationId"] === "string")
            setConversationId(payload["conversationId"]);
          if (typeof payload["title"] === "string") setConversationTitle(payload["title"]);
        } else if (event === "delta") {
          const text = payload["text"];
          if (typeof text === "string" && text)
            setMessages((rows) =>
              rows.map((row) =>
                row.key === input.assistantKey ? { ...row, content: row.content + text } : row,
              ),
            );
        } else if (event === "done") {
          const id =
            typeof payload["assistantMessageId"] === "string"
              ? payload["assistantMessageId"]
              : null;
          patch(input.assistantKey, { streaming: false, ...(id ? { id } : {}) });
          if (Array.isArray(payload["suggestions"]))
            setSuggestions(payload["suggestions"] as GuardSuggestion[]);
        } else if (event === "error") {
          const message =
            typeof payload["message"] === "string"
              ? payload["message"]
              : "Guard couldn't finish that answer. Please try again.";
          patch(input.assistantKey, { streaming: false, error: message });
        }
      });
      patch(input.assistantKey, { streaming: false });
      setHistory(null);
    } catch (cause) {
      const aborted = cause instanceof DOMException && cause.name === "AbortError";
      const message = aborted
        ? ""
        : cause instanceof Error
          ? cause.message
          : "Guard couldn't answer that. Check your connection and try again.";
      setMessages((rows) =>
        rows.map((row) =>
          row.key === input.assistantKey
            ? {
                ...row,
                streaming: false,
                error:
                  message || (row.content.trim() ? undefined : "Stopped before Guard answered."),
              }
            : row,
        ),
      );
      if (message) setError(message);
    } finally {
      abortRef.current = null;
      setPending(false);
    }
  }

  async function send(raw?: string) {
    const question = (raw ?? draft).trim();
    if (!question || pending || ready !== "yes") return;
    setDraft("");
    const assistantKey = newKey();
    setMessages((rows) => [
      ...rows,
      {
        key: newKey(),
        id: newKey(),
        role: "user",
        content: question,
        createdAt: new Date().toISOString(),
      },
      {
        key: assistantKey,
        id: assistantKey,
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
        streaming: true,
      },
    ]);
    await run({ question, assistantKey, regenerate: false });
  }

  async function retry() {
    if (pending) return;
    const lastUser = [...messages].reverse().find((row) => row.role === "user");
    if (!lastUser) return;
    const assistantKey = newKey();
    setMessages((rows) => {
      const copy = [...rows];
      while (copy.length > 0 && copy.at(-1)?.role === "assistant") copy.pop();
      return [
        ...copy,
        {
          key: assistantKey,
          id: assistantKey,
          role: "assistant",
          content: "",
          createdAt: new Date().toISOString(),
          streaming: true,
        },
      ];
    });
    await run({ question: lastUser.content, assistantKey, regenerate: true });
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setPending(false);
    setMessages((rows) =>
      rows.map((row) =>
        row.streaming
          ? {
              ...row,
              streaming: false,
              error: row.content.trim() ? undefined : "Stopped before Guard answered.",
            }
          : row,
      ),
    );
  }

  async function openHistory() {
    setView("history");
    setHistory(null);
    try {
      setHistory(await listConversations());
    } catch {
      setHistory([]);
    }
  }

  async function load(id: string) {
    try {
      const result = await loadConversation({ data: { id } });
      abortRef.current?.abort();
      setConversationId(result.id);
      setConversationTitle(result.title);
      setMessages(result.messages.map((message) => ({ ...message, key: message.id })));
      setSuggestions([]);
      setError("");
      setView("chat");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "That conversation couldn't open.");
    }
  }

  function reset() {
    abortRef.current?.abort();
    setConversationId(null);
    setConversationTitle("New conversation");
    setMessages([]);
    setSuggestions([]);
    setError("");
    setTicket(null);
    setView("chat");
    setDraft("");
  }

  async function remove(id: string) {
    try {
      await removeConversation({ data: { id } });
      setHistory((rows) => (rows ?? []).filter((row) => row.id !== id));
      if (id === conversationId) reset();
      toast.success("Conversation deleted");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Couldn't delete that conversation.");
    }
  }

  async function clearAll() {
    try {
      const result = await clearConversations();
      setHistory([]);
      reset();
      toast.success(`${result.removed} conversation${result.removed === 1 ? "" : "s"} deleted`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Couldn't delete your conversations.");
    }
  }

  async function rate(message: UiMessage, value: 1 | -1) {
    if (!conversationId) return;
    setRating((current) => ({ ...current, [message.key]: value }));
    try {
      await feedback({
        data: {
          conversationId,
          messageId: /^[0-9a-f-]{36}$/i.test(message.id) ? message.id : null,
          rating: value,
        },
      });
      toast.success(
        value === 1 ? "Thanks, that helps" : "Thanks. We'll use that to improve Guard.",
      );
    } catch {
      setRating((current) => {
        const next = { ...current };
        delete next[message.key];
        return next;
      });
    }
  }

  async function copy(message: UiMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy on this browser.");
    }
  }

  function openTicket() {
    const recent = messages
      .slice(-4)
      .map((row) => `${row.role === "user" ? "Admin" : "Guard"}: ${row.content}`)
      .join("\n\n")
      .slice(0, 2500);
    setTicketForm((form) => ({
      ...form,
      summary: form.summary || `Issue while using Guard.\n\n${recent}`,
    }));
    setTicket(null);
    setView("ticket");
  }

  async function submitTicket() {
    if (ticketBusy) return;
    setTicketBusy(true);
    try {
      const result = await fileTicket({
        data: {
          category: ticketForm.category,
          priority: ticketForm.priority,
          summary: ticketForm.summary,
          conversationId,
        },
      });
      setTicket(result);
      toast.success(`Ticket ${result.reference} created`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Couldn't create that ticket.");
    } finally {
      setTicketBusy(false);
    }
  }

  const goTo = (to: string) => {
    onClose();
    void navigate({ to: to as never });
  };

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label="GoGuard Intelligence"
      className={cn(
        "guard-panel fixed inset-0 z-[80] flex-col overflow-hidden bg-background",
        "sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(720px,86vh)] sm:w-[432px] sm:rounded-[30px] sm:border sm:shadow-2xl",
        open ? "flex" : "hidden",
      )}
    >
      <header className="guard-panel-head relative flex items-center gap-3 border-b px-4 py-3.5">
        {view !== "chat" ? (
          <button
            type="button"
            onClick={() => setView("chat")}
            aria-label="Back to conversation"
            className="rounded-full p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-4.5" />
          </button>
        ) : (
          <GuardOrb size={38} active={pending} />
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[15px] font-semibold tracking-tight">GoGuard Intelligence</p>
          <p className="truncate text-xs text-muted-foreground">
            {view === "history"
              ? "Your conversations"
              : view === "ticket"
                ? "GoGuard support"
                : conversationId
                  ? conversationTitle
                  : "Guard, your intelligent school assistant"}
          </p>
        </div>
        {view === "chat" && (
          <>
            <button
              type="button"
              onClick={() => void openHistory()}
              aria-label="Conversation history"
              className="rounded-full p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            >
              <History className="size-4.5" />
            </button>
            <button
              type="button"
              onClick={reset}
              aria-label="New conversation"
              className="rounded-full p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            >
              <MessageSquarePlus className="size-4.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Minimise Guard"
          className="rounded-full p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4.5" />
        </button>
      </header>

      {view === "history" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-4 pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {history?.length ?? 0} saved
            </p>
            <button
              type="button"
              onClick={() => void clearAll()}
              className="text-xs font-medium text-muted-foreground hover:text-destructive"
            >
              Delete all
            </button>
          </div>
          <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
            {history === null &&
              [0, 1, 2].map((row) => (
                <div key={row} className="h-16 animate-pulse rounded-2xl bg-secondary/60" />
              ))}
            {history?.length === 0 && (
              <p className="px-2 py-10 text-center text-sm text-muted-foreground">
                No saved conversations yet. Ask Guard something and it will appear here.
              </p>
            )}
            {history?.map((row) => (
              <div
                key={row.id}
                className={cn(
                  "group flex items-center gap-2 rounded-2xl border px-3 py-2.5",
                  row.id === conversationId ? "border-primary/30 bg-primary/5" : "bg-card",
                )}
              >
                <button
                  type="button"
                  onClick={() => void load(row.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-medium">{row.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {row.messageCount} messages, {formatRelative(row.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void remove(row.id)}
                  aria-label={`Delete ${row.title}`}
                  className="rounded-full p-2 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="border-t p-3">
            <Button variant="outline" className="w-full" onClick={reset}>
              <MessageSquarePlus /> Start a new conversation
            </Button>
          </div>
        </div>
      )}

      {view === "ticket" && (
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
          {ticket ? (
            <div className="space-y-4 py-6 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-checkin/15 text-checkin">
                <Check className="size-7" />
              </span>
              <div>
                <h3 className="text-lg font-semibold">Ticket created</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Reference{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {ticket.reference}
                  </span>
                </p>
                <p className="mt-3 text-sm text-muted-foreground">
                  The GoGuard team has been notified. A person will reply to your school email. This
                  is not a live chat, so keep the reference if you follow up.
                </p>
              </div>
              <Button onClick={() => setView("chat")}>Back to Guard</Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold">Create a support ticket</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Review the summary before sending. Your school name, branch and email are included
                  automatically.
                </p>
              </div>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Category</span>
                <select
                  value={ticketForm.category}
                  onChange={(event) =>
                    setTicketForm((form) => ({ ...form, category: event.target.value }))
                  }
                  className="h-10 w-full rounded-xl border bg-background px-3"
                >
                  {TICKET_CATEGORIES.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Priority</span>
                <select
                  value={ticketForm.priority}
                  onChange={(event) =>
                    setTicketForm((form) => ({
                      ...form,
                      priority: event.target.value as typeof form.priority,
                    }))
                  }
                  className="h-10 w-full rounded-xl border bg-background px-3"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">What happened?</span>
                <textarea
                  value={ticketForm.summary}
                  onChange={(event) =>
                    setTicketForm((form) => ({ ...form, summary: event.target.value }))
                  }
                  rows={8}
                  maxLength={4000}
                  className="w-full resize-y rounded-xl border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <span className="block text-xs text-muted-foreground">
                  {ticketForm.summary.length}/4000. Remove anything you do not want to share.
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setView("chat")}>
                  Cancel
                </Button>
                <Button
                  className="flex-1"
                  disabled={ticketBusy || ticketForm.summary.trim().length < 10}
                  onClick={() => void submitTicket()}
                >
                  {ticketBusy && <Loader2 className="size-4 animate-spin" />} Send ticket
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {view === "chat" && (
        <>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-2 pt-4">
            {ready === "checking" && (
              <div className="flex h-full items-center justify-center">
                <GuardThinking label="Checking access" />
              </div>
            )}

            {ready === "no" && (
              <div className="mx-auto max-w-sm py-10 text-center">
                <GuardOrb size={64} className="mx-auto" />
                <h3 className="mt-4 text-lg font-semibold">Guard is unavailable</h3>
                <p className="mt-2 text-sm text-muted-foreground">{reason}</p>
                <Button variant="outline" className="mt-5" onClick={onClose}>
                  Close
                </Button>
              </div>
            )}

            {ready === "yes" && messages.length === 0 && (
              <div className="space-y-5">
                <div className="flex flex-col items-center px-2 pt-4 text-center">
                  <GuardOrb size={76} />
                  <h2 className="mt-4 font-display text-xl font-semibold tracking-tight">
                    How can I help?
                  </h2>
                  <p className="mt-1.5 max-w-[19rem] text-sm leading-relaxed text-muted-foreground">
                    {GUARD_GREETING}
                  </p>
                </div>
                <div className="space-y-2">
                  {starters.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => void send(question)}
                      className="group flex w-full items-center gap-2 rounded-2xl border bg-card px-3.5 py-3 text-left text-sm transition hover:border-primary/30 hover:bg-primary/5"
                    >
                      <span className="min-w-0 flex-1">{question}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {ready === "yes" && messages.length > 0 && (
              <div className="space-y-4">
                {messages.map((message, index) => {
                  const isLast = index === messages.length - 1;
                  const rated = rating[message.key];
                  return (
                    <div
                      key={message.key}
                      className={cn(
                        "flex flex-col",
                        message.role === "user" ? "items-end" : "items-start",
                      )}
                    >
                      <div
                        className={cn(
                          "max-w-[88%] px-3.5 py-2.5",
                          message.role === "user"
                            ? "rounded-[20px] rounded-br-md bg-primary text-primary-foreground"
                            : "rounded-[20px] rounded-bl-md border bg-card text-card-foreground",
                        )}
                      >
                        {message.role === "assistant" ? (
                          message.content ? (
                            <GuardText text={message.content} />
                          ) : message.streaming ? (
                            <GuardThinking />
                          ) : null
                        ) : (
                          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">
                            {message.content}
                          </p>
                        )}
                        {message.streaming && message.content && (
                          <span className="guard-caret mt-1 inline-block h-3.5 w-[2px] translate-y-0.5 rounded-full bg-primary" />
                        )}
                      </div>

                      {message.error && (
                        <div className="mt-1.5 max-w-[88%] rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
                          {message.error}
                          {isLast && !pending && (
                            <button
                              type="button"
                              onClick={() => void retry()}
                              className="ml-2 font-semibold underline underline-offset-2"
                            >
                              Try again
                            </button>
                          )}
                        </div>
                      )}

                      {message.role === "assistant" && !message.streaming && message.content && (
                        <div className="mt-1 flex items-center gap-0.5 pl-1 text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => void copy(message)}
                            aria-label="Copy answer"
                            className="rounded-full p-1.5 transition hover:bg-secondary hover:text-foreground"
                          >
                            <Copy className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void rate(message, 1)}
                            aria-label="This helped"
                            aria-pressed={rated === 1}
                            className={cn(
                              "rounded-full p-1.5 transition hover:bg-secondary hover:text-foreground",
                              rated === 1 && "text-checkin",
                            )}
                          >
                            <ThumbsUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void rate(message, -1)}
                            aria-label="This did not help"
                            aria-pressed={rated === -1}
                            className={cn(
                              "rounded-full p-1.5 transition hover:bg-secondary hover:text-foreground",
                              rated === -1 && "text-destructive",
                            )}
                          >
                            <ThumbsDown className="size-3.5" />
                          </button>
                          {isLast && !pending && (
                            <button
                              type="button"
                              onClick={() => void retry()}
                              aria-label="Retry answer"
                              className="rounded-full p-1.5 transition hover:bg-secondary hover:text-foreground"
                            >
                              <RotateCcw className="size-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      {isLast && suggestions.length > 0 && !pending && (
                        <div className="mt-2 flex flex-wrap gap-1.5 pl-1">
                          {suggestions.map((suggestion) => (
                            <button
                              key={suggestion.to}
                              type="button"
                              onClick={() => goTo(suggestion.to)}
                              className="inline-flex items-center gap-1 rounded-full border bg-background px-3 py-1.5 text-xs font-medium transition hover:border-primary/40 hover:bg-primary/5"
                            >
                              {suggestion.label}
                              <ChevronRight className="size-3" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {ready === "yes" && (
            <div className="border-t bg-background/80 px-3 pb-2 pt-2">
              {error && (
                <div className="mb-2 flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <span className="min-w-0 flex-1">{error}</span>
                  <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
                    <X className="size-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2 rounded-[24px] border bg-card p-1.5 pl-3 focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10">
                <textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                  rows={1}
                  maxLength={1500}
                  placeholder="Ask Guard anything about GoGuard"
                  aria-label="Message Guard"
                  className="max-h-32 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground"
                />
                {pending ? (
                  <button
                    type="button"
                    onClick={stop}
                    aria-label="Stop generating"
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition hover:bg-secondary/80"
                  >
                    <Square className="size-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void send()}
                    disabled={!draft.trim()}
                    aria-label="Send message"
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-40"
                  >
                    <ArrowUp className="size-4.5" />
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
                <button
                  type="button"
                  onClick={openTicket}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition hover:text-foreground"
                >
                  <LifeBuoy className="size-3" /> Contact GoGuard support
                </button>
                <a
                  href="https://theflowx.co.uk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-muted-foreground transition hover:text-foreground"
                >
                  Powered by <span className="font-semibold tracking-tight">FlowX</span>
                </a>
              </div>
              <p className="sr-only">{GUARD_DISCLOSURE}</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

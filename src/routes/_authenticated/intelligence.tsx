import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  BookOpen,
  Building2,
  CircleDollarSign,
  Clock,
  Gauge,
  LifeBuoy,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";

import { Brand } from "@/components/brand";
import { GuardOrb } from "@/components/intelligence/guard-orb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/use-me";
import { cn } from "@/lib/utils";
import { microsToGbp } from "@/lib/intelligence/config";
import type { IntelligenceOverview, KnowledgeRow } from "@/lib/intelligence/types";
import {
  getIntelligenceOverview,
  listIntelligenceKnowledge,
  purgeIntelligenceHistory,
  resolveIntelligenceQuestion,
  saveIntelligenceKnowledge,
  saveIntelligenceSettings,
  setIntelligenceKnowledgeStatus,
  setIntelligenceSchoolAccess,
  setIntelligenceTicketStatus,
} from "@/lib/intelligence.functions";

export const Route = createFileRoute("/_authenticated/intelligence")({
  head: () => ({
    meta: [
      { title: "Intelligence · GoGuard" },
      {
        name: "description",
        content: "Guard usage, knowledge, school access, support tickets and spending controls.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: IntelligencePage,
});

const TABS = ["Overview", "Knowledge", "Schools", "Tickets", "Settings"] as const;
type Tab = (typeof TABS)[number];

const money = (micros: number, fx: number) =>
  `£${microsToGbp(micros, fx).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const compact = (value: number) =>
  value.toLocaleString("en-GB", { notation: value > 9999 ? "compact" : "standard" });

function IntelligencePage() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<Tab>("Overview");
  const [overview, setOverview] = useState<IntelligenceOverview | null>(null);
  const [knowledge, setKnowledge] = useState<KnowledgeRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [draftArticle, setDraftArticle] = useState<Partial<KnowledgeRow> | null>(null);

  const loadOverview = useServerFn(getIntelligenceOverview);
  const loadKnowledge = useServerFn(listIntelligenceKnowledge);

  const refresh = useCallback(async () => {
    if (!me?.isSuperAdmin) return;
    setLoading(true);
    try {
      const [nextOverview, nextKnowledge] = await Promise.all([loadOverview(), loadKnowledge()]);
      setOverview(nextOverview);
      setKnowledge(nextKnowledge);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load Intelligence data.");
    } finally {
      setLoading(false);
    }
  }, [me?.isSuperAdmin, loadOverview, loadKnowledge]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Brand to="/dashboard" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              <Sparkles className="size-3.5" /> Intelligence
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link to="/dashboard">Back to app</Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className={cn("size-4", loading && "animate-spin")} /> Refresh
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {me && !me.isSuperAdmin ? (
          <div className="mx-auto max-w-md rounded-3xl border p-8 text-center">
            <ShieldAlert className="mx-auto size-10 text-destructive" aria-hidden />
            <h1 className="mt-4 text-2xl font-bold">Intelligence access required</h1>
            <p className="mt-2 text-muted-foreground">
              This section is for GoGuard platform administrators only.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
                  <GuardOrb size={30} /> GoGuard Intelligence
                </h1>
                <p className="text-sm text-muted-foreground">
                  Measured usage, approved knowledge, school access and spending. No estimated
                  figures: every number comes from recorded requests.
                </p>
              </div>
              {overview && (
                <div className="rounded-2xl border bg-card px-4 py-2 text-sm">
                  <span className="text-muted-foreground">Provider </span>
                  <span className="font-semibold">{overview.settings.provider}</span>
                  <span className="mx-1.5 text-muted-foreground">/</span>
                  <span className="font-mono text-xs font-semibold">{overview.settings.model}</span>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-b pb-3">
              {TABS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTab(item)}
                  className={cn(
                    "rounded-full px-4 py-1.5 text-sm font-medium",
                    tab === item
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {item}
                </button>
              ))}
            </div>

            {!overview ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                Loading measured data…
              </p>
            ) : (
              <div className="mt-5">
                {tab === "Overview" && (
                  <Overview
                    overview={overview}
                    onWriteArticle={(question) => {
                      setDraftArticle({
                        title: question.slice(0, 120),
                        content: "",
                        category: "General",
                      });
                      setTab("Knowledge");
                    }}
                  />
                )}
                {tab === "Knowledge" && (
                  <Knowledge
                    rows={knowledge}
                    draft={draftArticle}
                    setDraft={setDraftArticle}
                    reload={refresh}
                  />
                )}
                {tab === "Schools" && <Schools overview={overview} reload={refresh} />}
                {tab === "Tickets" && <Tickets overview={overview} reload={refresh} />}
                {tab === "Settings" && <SettingsTab overview={overview} reload={refresh} />}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Activity;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Overview({
  overview,
  onWriteArticle,
}: {
  overview: IntelligenceOverview;
  onWriteArticle: (question: string) => void;
}) {
  const { totals, settings } = overview;
  const used = Math.max(0, totals.monthCostMicros);
  const budget = Math.max(1, totals.budgetMicros);
  const percent = Math.min(100, Math.round((used / budget) * 100));
  const satisfaction =
    totals.positiveFeedback + totals.negativeFeedback > 0
      ? Math.round(
          (totals.positiveFeedback / (totals.positiveFeedback + totals.negativeFeedback)) * 100,
        )
      : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Conversations" value={compact(totals.conversations)} icon={MessageSquare} />
        <Stat label="Messages" value={compact(totals.messages)} icon={Activity} />
        <Stat
          label="Today"
          value={compact(totals.todayRequests)}
          hint="Requests across all schools"
          icon={Gauge}
        />
        <Stat
          label="Average reply"
          value={
            totals.averageLatencyMs ? `${(totals.averageLatencyMs / 1000).toFixed(1)}s` : "No data"
          }
          icon={Clock}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">This month's spending</p>
            <p className="text-sm">
              <span className="font-semibold">{money(used, settings.usdPerGbp)}</span>
              <span className="text-muted-foreground"> of {money(budget, settings.usdPerGbp)}</span>
            </p>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                percent > 85 ? "bg-destructive" : percent > 60 ? "bg-signal" : "bg-primary",
              )}
              style={{ width: `${Math.max(1, percent)}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>{percent}% of the configured budget used</span>
            <span>
              {compact(totals.monthRequests)} requests,{" "}
              {compact(totals.promptTokens + totals.completionTokens)} tokens all time
            </span>
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <p className="text-sm font-semibold">Answer quality</p>
          <div className="mt-3 flex items-center gap-4 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <ThumbsUp className="size-4 text-checkin" /> {totals.positiveFeedback}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ThumbsDown className="size-4 text-destructive" /> {totals.negativeFeedback}
            </span>
            <span className="ml-auto font-semibold">
              {satisfaction === null ? "No ratings" : `${satisfaction}%`}
            </span>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {totals.unanswered} unanswered school questions and {totals.openTickets} open tickets.
          </p>
        </div>
      </div>

      <section>
        <h2 className="mb-2 text-sm font-semibold">Usage by school</h2>
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">School</th>
                <th className="px-4 py-2.5">Guard</th>
                <th className="px-4 py-2.5 text-right">Requests</th>
                <th className="px-4 py-2.5 text-right">Input tokens</th>
                <th className="px-4 py-2.5 text-right">Output tokens</th>
                <th className="px-4 py-2.5 text-right">Est. cost</th>
              </tr>
            </thead>
            <tbody>
              {overview.bySchool.map((row) => (
                <tr key={row.orgId} className="border-t">
                  <td className="px-4 py-2.5 font-medium">{row.name}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        row.enabled
                          ? "bg-checkin/15 text-checkin"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {row.enabled ? "On" : "Off"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">{compact(row.requests)}</td>
                  <td className="px-4 py-2.5 text-right">{compact(row.promptTokens)}</td>
                  <td className="px-4 py-2.5 text-right">{compact(row.completionTokens)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {money(row.costMicros, settings.usdPerGbp)}
                  </td>
                </tr>
              ))}
              {overview.bySchool.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    No schools yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border bg-card">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Unanswered questions</h2>
          <div className="max-h-72 space-y-2 overflow-y-auto p-3">
            {overview.recentQuestions.length === 0 && (
              <p className="px-1 py-6 text-center text-sm text-muted-foreground">
                Nothing waiting. Questions with no knowledge match appear here.
              </p>
            )}
            {overview.recentQuestions.map((row) => (
              <div key={row.id} className="rounded-xl bg-secondary/40 p-3">
                <p className="text-sm">{row.question}</p>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {row.orgName} · {new Date(row.createdAt).toLocaleDateString("en-GB")} ·{" "}
                    {row.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => onWriteArticle(row.question)}
                    className="font-semibold text-primary hover:underline"
                  >
                    Write article
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border bg-card">
          <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
            <TriangleAlert className="size-4 text-signal-foreground" /> Recent errors
          </h2>
          <div className="max-h-72 space-y-2 overflow-y-auto p-3">
            {overview.errors.length === 0 && (
              <p className="px-1 py-6 text-center text-sm text-muted-foreground">
                No provider or streaming errors recorded.
              </p>
            )}
            {overview.errors.map((row) => (
              <div key={row.id} className="rounded-xl bg-secondary/40 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold">{row.code}</span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(row.createdAt).toLocaleString("en-GB")}
                  </span>
                </div>
                {row.message && <p className="mt-1 text-muted-foreground">{row.message}</p>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function Knowledge({
  rows,
  draft,
  setDraft,
  reload,
}: {
  rows: KnowledgeRow[];
  draft: Partial<KnowledgeRow> | null;
  setDraft: (next: Partial<KnowledgeRow> | null) => void;
  reload: () => Promise<void>;
}) {
  const save = useServerFn(saveIntelligenceKnowledge);
  const setStatus = useServerFn(setIntelligenceKnowledgeStatus);
  const [busy, setBusy] = useState(false);
  const form = useMemo(
    () => ({
      id: draft?.id ?? null,
      title: draft?.title ?? "",
      category: draft?.category ?? "General",
      content: draft?.content ?? "",
      keywords: (draft?.keywords ?? []).join(", "),
      status: (draft?.status ?? "draft") as KnowledgeRow["status"],
      source: draft?.source ?? "manual",
    }),
    [draft],
  );
  const [fields, setFields] = useState(form);
  useEffect(() => setFields(form), [form]);

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      await save({
        data: {
          id: fields.id,
          title: fields.title,
          category: fields.category,
          content: fields.content,
          keywords: fields.keywords
            .split(",")
            .map((word) => word.trim())
            .filter(Boolean),
          status: fields.status,
          source: fields.source,
        },
      });
      toast.success(fields.status === "published" ? "Article published" : "Article saved");
      setDraft(null);
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that article.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
      <section className="rounded-2xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <BookOpen className="size-4" /> Approved articles
          </h2>
          <Button size="sm" variant="outline" onClick={() => setDraft({})}>
            <Plus className="size-4" /> New
          </Button>
        </div>
        <div className="max-h-[34rem] space-y-2 overflow-y-auto p-3">
          {rows.length === 0 && (
            <p className="px-1 py-8 text-center text-sm text-muted-foreground">
              No extra articles yet. Guard starts with its built-in GoGuard knowledge.
            </p>
          )}
          {rows.map((row) => (
            <div key={row.id} className="rounded-xl border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{row.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.category} · {row.status} ·{" "}
                    {new Date(row.updatedAt).toLocaleDateString("en-GB")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => setDraft(row)}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = row.status === "published" ? "draft" : "published";
                      void setStatus({ data: { id: row.id, status: next } })
                        .then(reload)
                        .then(() =>
                          toast.success(next === "published" ? "Published" : "Unpublished"),
                        )
                        .catch(() => toast.error("Couldn't change that article."));
                    }}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary"
                  >
                    {row.status === "published" ? "Unpublish" : "Publish"}
                  </button>
                </div>
              </div>
              <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{row.content}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-4">
        <h2 className="text-sm font-semibold">{fields.id ? "Edit article" : "New article"}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Published articles are retrieved by keyword and sent as data. They cannot change Guard's
          rules or reveal another school's information.
        </p>
        <div className="mt-3 space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Title</span>
            <Input
              value={fields.title}
              maxLength={160}
              onChange={(event) => setFields((f) => ({ ...f, title: event.target.value }))}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Category</span>
              <Input
                value={fields.category}
                maxLength={60}
                onChange={(event) => setFields((f) => ({ ...f, category: event.target.value }))}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Status</span>
              <select
                value={fields.status}
                onChange={(event) =>
                  setFields((f) => ({ ...f, status: event.target.value as KnowledgeRow["status"] }))
                }
                className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Content</span>
            <textarea
              value={fields.content}
              rows={10}
              maxLength={20000}
              onChange={(event) => setFields((f) => ({ ...f, content: event.target.value }))}
              className="w-full resize-y rounded-xl border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Keywords</span>
            <Input
              value={fields.keywords}
              placeholder="bus, tracking, driver location"
              onChange={(event) => setFields((f) => ({ ...f, keywords: event.target.value }))}
            />
            <span className="block text-xs text-muted-foreground">Separate with commas.</span>
          </label>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>
              Clear
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={busy || fields.title.trim().length < 3 || fields.content.trim().length < 20}
            >
              <Save className="size-4" /> Save article
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Schools({
  overview,
  reload,
}: {
  overview: IntelligenceOverview;
  reload: () => Promise<void>;
}) {
  const save = useServerFn(setIntelligenceSchoolAccess);
  const [edits, setEdits] = useState<Record<string, { enabled: boolean; limit: string }>>({});
  useEffect(() => {
    setEdits(
      Object.fromEntries(
        overview.access.map((row) => [
          row.orgId,
          { enabled: row.enabled, limit: row.dailyLimit === null ? "" : String(row.dailyLimit) },
        ]),
      ),
    );
  }, [overview.access]);

  async function commit(orgId: string) {
    const edit = edits[orgId];
    if (!edit) return;
    try {
      await save({
        data: {
          orgId,
          enabled: edit.enabled,
          dailyLimit: edit.limit.trim() === "" ? null : Math.max(1, Number(edit.limit) || 1),
        },
      });
      toast.success("School access saved");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that school.");
    }
  }

  return (
    <section className="rounded-2xl border bg-card">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        <Building2 className="size-4" /> School-level access
      </h2>
      <div className="divide-y">
        {overview.access.map((row) => {
          const edit = edits[row.orgId] ?? { enabled: row.enabled, limit: "" };
          return (
            <div key={row.orgId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{row.name}</p>
                <p className="text-xs text-muted-foreground">
                  {overview.bySchool.find((school) => school.orgId === row.orgId)?.requests ?? 0}{" "}
                  requests recorded
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={edit.enabled}
                  onChange={(event) =>
                    setEdits((current) => ({
                      ...current,
                      [row.orgId]: { ...edit, enabled: event.target.checked },
                    }))
                  }
                  className="size-4"
                />
                Guard on
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Daily limit</span>
                <Input
                  value={edit.limit}
                  inputMode="numeric"
                  placeholder="Default"
                  onChange={(event) =>
                    setEdits((current) => ({
                      ...current,
                      [row.orgId]: { ...edit, limit: event.target.value.replace(/\D/g, "") },
                    }))
                  }
                  className="h-9 w-24"
                />
              </label>
              <Button size="sm" variant="outline" onClick={() => void commit(row.orgId)}>
                Save
              </Button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Tickets({
  overview,
  reload,
}: {
  overview: IntelligenceOverview;
  reload: () => Promise<void>;
}) {
  const setStatus = useServerFn(setIntelligenceTicketStatus);
  const resolve = useServerFn(resolveIntelligenceQuestion);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border bg-card">
        <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
          <LifeBuoy className="size-4" /> Support tickets
        </h2>
        <div className="max-h-[36rem] space-y-2 overflow-y-auto p-3">
          {overview.recentTickets.length === 0 && (
            <p className="px-1 py-8 text-center text-sm text-muted-foreground">No tickets yet.</p>
          )}
          {overview.recentTickets.map((row) => (
            <div key={row.id} className="rounded-xl border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold">{row.reference}</span>
                <select
                  value={row.status}
                  onChange={(event) => {
                    void setStatus({ data: { id: row.id, status: event.target.value as "open" } })
                      .then(reload)
                      .catch(() => toast.error("Couldn't update that ticket."));
                  }}
                  className="h-8 rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="open">Open</option>
                  <option value="acknowledged">Acknowledged</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <p className="mt-1 text-sm font-medium">
                {row.orgName} · {row.category} · {row.priority}
              </p>
              <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{row.summary}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {new Date(row.createdAt).toLocaleString("en-GB")}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Question log</h2>
        <div className="max-h-[36rem] space-y-2 overflow-y-auto p-3">
          {overview.recentQuestions.length === 0 && (
            <p className="px-1 py-8 text-center text-sm text-muted-foreground">
              Every recent question matched approved knowledge.
            </p>
          )}
          {overview.recentQuestions.map((row) => (
            <div key={row.id} className="rounded-xl border p-3">
              <p className="text-sm">{row.question}</p>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {row.orgName} · {row.status}
                </span>
                {row.status === "open" && (
                  <button
                    type="button"
                    onClick={() => {
                      void resolve({ data: { id: row.id, status: "dismissed" } })
                        .then(reload)
                        .catch(() => toast.error("Couldn't update that question."));
                    }}
                    className="font-medium hover:text-foreground"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function SettingsTab({
  overview,
  reload,
}: {
  overview: IntelligenceOverview;
  reload: () => Promise<void>;
}) {
  const save = useServerFn(saveIntelligenceSettings);
  const purge = useServerFn(purgeIntelligenceHistory);
  const [form, setForm] = useState({
    enabled: overview.settings.enabled,
    monthlyBudgetGbp: String(overview.settings.monthlyBudgetGbp),
    usdPerGbp: String(overview.settings.usdPerGbp),
    perSchoolDailyMessages: String(overview.settings.perSchoolDailyMessages),
    perUserHourlyMessages: String(overview.settings.perUserHourlyMessages),
    maxOutputTokens: String(overview.settings.maxOutputTokens),
    retentionDays: String(overview.settings.retentionDays),
    operationalTools: overview.settings.operationalTools,
    supportEmail: overview.settings.supportEmail,
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({
      enabled: overview.settings.enabled,
      monthlyBudgetGbp: String(overview.settings.monthlyBudgetGbp),
      usdPerGbp: String(overview.settings.usdPerGbp),
      perSchoolDailyMessages: String(overview.settings.perSchoolDailyMessages),
      perUserHourlyMessages: String(overview.settings.perUserHourlyMessages),
      maxOutputTokens: String(overview.settings.maxOutputTokens),
      retentionDays: String(overview.settings.retentionDays),
      operationalTools: overview.settings.operationalTools,
      supportEmail: overview.settings.supportEmail,
    });
  }, [overview.settings]);

  async function submit() {
    setBusy(true);
    try {
      await save({
        data: {
          enabled: form.enabled,
          monthlyBudgetGbp: Number(form.monthlyBudgetGbp),
          usdPerGbp: Number(form.usdPerGbp),
          perSchoolDailyMessages: Number(form.perSchoolDailyMessages),
          perUserHourlyMessages: Number(form.perUserHourlyMessages),
          maxOutputTokens: Number(form.maxOutputTokens),
          retentionDays: Number(form.retentionDays),
          operationalTools: form.operationalTools,
          supportEmail: form.supportEmail,
        },
      });
      toast.success("Guard settings saved");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save those settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Settings2 className="size-4" /> Guard controls
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          The model is set with INTELLIGENCE_MODEL on the server. Only one provider is active.
        </p>

        <label className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-secondary/40 p-3 text-sm">
          <span>
            <span className="block font-medium">Guard enabled</span>
            <span className="text-xs text-muted-foreground">
              Off pauses Guard for every school without touching the rest of GoGuard.
            </span>
          </span>
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(event) => setForm((f) => ({ ...f, enabled: event.target.checked }))}
            className="size-5"
          />
        </label>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Monthly budget (£)</span>
            <Input
              value={form.monthlyBudgetGbp}
              inputMode="decimal"
              onChange={(event) => setForm((f) => ({ ...f, monthlyBudgetGbp: event.target.value }))}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">USD per GBP</span>
            <Input
              value={form.usdPerGbp}
              inputMode="decimal"
              onChange={(event) => setForm((f) => ({ ...f, usdPerGbp: event.target.value }))}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Per school, per day</span>
            <Input
              value={form.perSchoolDailyMessages}
              inputMode="numeric"
              onChange={(event) =>
                setForm((f) => ({ ...f, perSchoolDailyMessages: event.target.value }))
              }
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Per user, per hour</span>
            <Input
              value={form.perUserHourlyMessages}
              inputMode="numeric"
              onChange={(event) =>
                setForm((f) => ({ ...f, perUserHourlyMessages: event.target.value }))
              }
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Max output tokens</span>
            <Input
              value={form.maxOutputTokens}
              inputMode="numeric"
              onChange={(event) => setForm((f) => ({ ...f, maxOutputTokens: event.target.value }))}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Retention (days)</span>
            <Input
              value={form.retentionDays}
              inputMode="numeric"
              onChange={(event) => setForm((f) => ({ ...f, retentionDays: event.target.value }))}
            />
          </label>
        </div>

        <label className="mt-3 block space-y-1 text-sm">
          <span className="font-medium">Support email for tickets</span>
          <Input
            value={form.supportEmail}
            type="email"
            onChange={(event) => setForm((f) => ({ ...f, supportEmail: event.target.value }))}
          />
        </label>

        <label className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-secondary/40 p-3 text-sm">
          <span>
            <span className="block font-medium">Operational intelligence</span>
            <span className="text-xs text-muted-foreground">
              Feature flag. Off means Guard cannot discuss today's trips, boarding or tracking.
            </span>
          </span>
          <input
            type="checkbox"
            checked={form.operationalTools}
            onChange={(event) => setForm((f) => ({ ...f, operationalTools: event.target.checked }))}
            className="size-5"
          />
        </label>

        <Button className="mt-4" onClick={() => void submit()} disabled={busy}>
          <Save className="size-4" /> Save settings
        </Button>
      </section>

      <section className="space-y-4">
        <div className="rounded-2xl border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <CircleDollarSign className="size-4" /> Current model
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Provider</dt>
              <dd className="font-medium">{overview.settings.provider}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Model</dt>
              <dd className="font-mono text-xs font-medium">{overview.settings.model}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Budget used this month</dt>
              <dd className="font-medium">
                {money(overview.totals.monthCostMicros, overview.settings.usdPerGbp)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Budget limit</dt>
              <dd className="font-medium">
                {money(overview.totals.budgetMicros, overview.settings.usdPerGbp)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Retention</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Delete conversations whose last message is older than the retention window. Messages and
            their content are removed together.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => {
              void purge()
                .then((result) => {
                  toast.success(
                    result.removed === 0
                      ? "Nothing is older than the retention window."
                      : `${result.removed} conversations deleted`,
                  );
                  return reload();
                })
                .catch(() => toast.error("Couldn't run the retention clean-up."));
            }}
          >
            Run clean-up now
          </Button>
        </div>

        <div className="rounded-2xl border border-signal/40 bg-signal/10 p-4 text-sm">
          <p className="font-medium">What Guard never sends</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Pupil names, parent contacts, photos, precise locations and private pupil records never
            leave GoGuard. School facts are aggregate counts and plan dates only. Live operational
            questions stay disabled until the flag above is approved and tested.
          </p>
        </div>
      </section>
    </div>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  listAllTasks,
  createTask,
  listAllSubmissions,
  reviewSubmission,
  listMarketers,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/growth/admin/tasks")({
  head: () =>
    pageSeo({
      title: "Tasks · GoGuard",
      description: "Admin task management for Growth Partners.",
      path: "/growth/admin/tasks",
      noindex: true,
    }),
  component: AdminTasks,
});

interface Task {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  due_at: string | null;
  created_at: string;
  marketer_name: string;
  pending_submissions?: number;
  approved_submissions?: number;
}

interface Submission {
  id: string;
  task_id: string;
  task_title: string;
  marketer_name: string;
  submission_text: string | null;
  file_url: string | null;
  status: string;
  review_notes: string | null;
  created_at: string;
}

function AdminTasks() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listTasksFn = useServerFn(listAllTasks);
  const createFn = useServerFn(createTask);
  const listSubsFn = useServerFn(listAllSubmissions);
  const reviewFn = useServerFn(reviewSubmission);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("medium");
  const [marketerId, setMarketerId] = useState("all");
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: marketers } = useQuery({
    queryKey: ["admin-marketers", "all"],
    queryFn: async () => {
      try {
        return await listMarketers({ data: { status: "all" } });
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: tasks, isLoading } = useQuery<Task[]>({
    queryKey: ["admin-tasks"],
    queryFn: async () => {
      try {
        return (await listTasksFn()) as Task[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: submissions } = useQuery<Submission[]>({
    queryKey: ["admin-submissions"],
    queryFn: async () => {
      try {
        return (await listSubsFn()) as Submission[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await createFn({
        data: {
          title: title.trim(),
          description: description.trim() || undefined,
          priority: priority as "low" | "medium" | "high" | "urgent",
          marketerId: marketerId === "all" ? "" : marketerId,
          dueAt: dueAt || undefined,
        },
      });
      setMsg("Task created.");
      setTitle("");
      setDescription("");
      setDueAt("");
      queryClient.invalidateQueries({ queryKey: ["admin-tasks"] });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to create task.");
    } finally {
      setBusy(false);
    }
  };

  const handleReview = async (id: string, status: "approved" | "rejected") => {
    setActionBusy(id);
    try {
      await reviewFn({ data: { submissionId: id, status, reviewNotes: reviewNotes[id] } });
      queryClient.invalidateQueries({ queryKey: ["admin-submissions"] });
    } catch (e) {
      console.error("Review failed", e);
    } finally {
      setActionBusy(null);
    }
  };

  if (isLoading) {
    return (
      <div className="relative flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold">Task management</h1>
            <p className="mt-2 text-muted-foreground">Create tasks and review partner submissions.</p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <div className="mt-8 glass rounded-3xl p-6">
          <h2 className="font-display text-xl font-bold">Create a task</h2>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleCreate}>
            <div className="sm:col-span-2">
              <Label>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="sm:col-span-2">
              <Label>Description</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            </div>
            <div>
              <Label>Priority</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                {["low", "medium", "high", "urgent"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Assign to</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={marketerId}
                onChange={(e) => setMarketerId(e.target.value)}
              >
                <option value="all">All partners (broadcast)</option>
                {(marketers ?? []).map((m: { id: string; full_name: string }) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Due date (optional)</Label>
              <Input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy || !title.trim()}>
                {busy ? "Creating…" : "Create task"}
              </Button>
              {msg && <p className="mt-2 text-sm text-muted-foreground">{msg}</p>}
            </div>
          </form>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Title</th>
                <th className="py-3 px-4 text-left font-medium">Assigned to</th>
                <th className="py-3 px-4 text-left font-medium">Priority</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Submissions</th>
                <th className="py-3 px-4 text-left font-medium">Due</th>
              </tr>
            </thead>
            <tbody>
              {(tasks ?? []).map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="py-3 px-4 font-medium">{t.title}</td>
                  <td className="py-3 px-4">{t.marketer_name}</td>
                  <td className="py-3 px-4">{t.priority}</td>
                  <td className="py-3 px-4">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t.status}</span>
                  </td>
                  <td className="py-3 px-4 text-xs text-muted-foreground">
                    {t.pending_submissions ?? 0} pending, {t.approved_submissions ?? 0} approved
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {t.due_at ? new Date(t.due_at).toLocaleDateString("en-NG") : "-"}
                  </td>
                </tr>
              ))}
              {(tasks ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">
                    No tasks yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-8 glass rounded-3xl p-6">
          <h2 className="font-display text-xl font-bold">Submissions to review</h2>
          <div className="mt-4 space-y-4">
            {(submissions ?? []).map((s) => (
              <div key={s.id} className="rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <p className="font-medium">{s.task_title}</p>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{s.status}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.marketer_name} · {new Date(s.created_at).toLocaleDateString("en-NG")}
                </p>
                {s.submission_text && (
                  <p className="mt-2 text-sm">{s.submission_text}</p>
                )}
                {s.file_url && (
                  <a href={s.file_url} className="mt-1 block text-xs text-primary underline" target="_blank" rel="noreferrer">
                    Attachment
                  </a>
                )}
                {s.status === "pending" && (
                  <div className="mt-3 flex items-center gap-2">
                    <Input
                      className="h-8 flex-1 text-xs"
                      placeholder="Review notes"
                      value={reviewNotes[s.id] ?? ""}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      onClick={() => handleReview(s.id, "approved")}
                      disabled={actionBusy === s.id}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleReview(s.id, "rejected")}
                      disabled={actionBusy === s.id}
                    >
                      Reject
                    </Button>
                  </div>
                )}
                {s.review_notes && (
                  <p className="mt-2 text-xs text-muted-foreground">Notes: {s.review_notes}</p>
                )}
              </div>
            ))}
            {(submissions ?? []).length === 0 && (
              <p className="text-muted-foreground">No submissions yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
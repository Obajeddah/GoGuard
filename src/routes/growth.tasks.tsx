import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listMyTasks, submitTask, listMySubmissions } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/growth/tasks")({
  head: () =>
    pageSeo({
      title: "Tasks · GoGuard",
      description: "Your assigned Growth Partner tasks.",
      path: "/growth/tasks",
      noindex: true,
    }),
  component: GrowthTasks,
});

interface Task {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  due_at: string | null;
  created_at: string;
  my_submission_status: string | null;
  my_submission_at: string | null;
  my_review_notes: string | null;
}

interface Submission {
  id: string;
  task_id: string;
  task_title: string;
  status: string;
  review_notes: string | null;
  created_at: string;
}

function GrowthTasks() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listMyTasks);
  const submitFn = useServerFn(submitTask);
  const subsFn = useServerFn(listMySubmissions);

  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: tasks, isLoading } = useQuery<Task[]>({
    queryKey: ["my-tasks"],
    queryFn: async () => {
      try {
        return (await listFn()) as Task[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: submissions } = useQuery<Submission[]>({
    queryKey: ["my-submissions"],
    queryFn: async () => {
      try {
        return (await subsFn()) as Submission[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setMsg(null);
    try {
      await submitFn({ data: { taskId: selected, submissionText: text, fileUrl: fileUrl || undefined } });
      setMsg("Submitted for review.");
      setText("");
      setFileUrl("");
      setSelected(null);
      queryClient.invalidateQueries({ queryKey: ["my-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["my-submissions"] });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to submit.");
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="relative flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const list = tasks ?? [];

  return (
    <div className="relative">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold">Tasks</h1>
            <p className="mt-2 text-muted-foreground">Tasks assigned to you by the GoGuard team.</p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
            Back to dashboard
          </Button>
        </div>

        <div className="mt-8 space-y-4">
          {list.map((t) => (
            <div key={t.id} className="glass rounded-3xl p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">{t.title}</p>
                  {t.description && <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t.priority}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t.status}</span>
                </div>
              </div>
              {t.due_at && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Due: {new Date(t.due_at).toLocaleDateString("en-NG")}
                </p>
              )}
              {t.my_submission_status === "pending" ? (
                <p className="mt-3 text-sm text-muted-foreground">Submitted, waiting for review.</p>
              ) : t.my_submission_status === "approved" ? (
                <p className="mt-3 text-sm text-green-700">Approved. Thank you.</p>
              ) : t.my_submission_status === "rejected" ? (
                <>
                  {t.my_review_notes && (
                    <p className="mt-3 text-sm text-red-600">Review notes: {t.my_review_notes}</p>
                  )}
                  <Button className="mt-3" size="sm" onClick={() => setSelected(t.id)}>
                    Resubmit
                  </Button>
                </>
              ) : selected !== t.id ? (
                <Button className="mt-3" size="sm" onClick={() => setSelected(t.id)}>
                  Submit completion
                </Button>
              ) : (
                <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
                  <div>
                    <Label>Submission notes</Label>
                    <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} />
                  </div>
                  <div>
                    <Label>File URL (optional)</Label>
                    <Input value={fileUrl} onChange={(e) => setFileUrl(e.target.value)} />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={busy}>
                      {busy ? "Submitting…" : "Submit"}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelected(null)}>
                      Cancel
                    </Button>
                  </div>
                  {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
                </form>
              )}
            </div>
          ))}
          {list.length === 0 && (
            <p className="text-muted-foreground">No tasks assigned.</p>
          )}
        </div>

        {(submissions ?? []).length > 0 && (
          <div className="mt-8 glass rounded-3xl p-6">
            <h2 className="font-display text-xl font-bold">Your submissions</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="py-2 px-4 text-left font-medium">Task</th>
                    <th className="py-2 px-4 text-left font-medium">Status</th>
                    <th className="py-2 px-4 text-left font-medium">Submitted</th>
                    <th className="py-2 px-4 text-left font-medium">Review notes</th>
                  </tr>
                </thead>
                <tbody>
                  {(submissions ?? []).map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="py-2 px-4 font-medium">{s.task_title}</td>
                      <td className="py-2 px-4">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{s.status}</span>
                      </td>
                      <td className="py-2 px-4 text-muted-foreground">
                        {new Date(s.created_at).toLocaleDateString("en-NG")}
                      </td>
                      <td className="py-2 px-4 text-muted-foreground">{s.review_notes ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
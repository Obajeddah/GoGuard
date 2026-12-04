import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { sendNotification, listMarketers } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/growth/admin/notifications")({
  head: () =>
    pageSeo({
      title: "Notifications · GoGuard",
      description: "Send notifications to Growth Partners.",
      path: "/growth/admin/notifications",
      noindex: true,
    }),
  component: AdminNotifications,
});

function AdminNotifications() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sendFn = useServerFn(sendNotification);

  const [marketerId, setMarketerId] = useState("all");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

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

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await sendFn({
        data: {
          marketerId: marketerId === "all" ? "" : marketerId,
          title: title.trim(),
          body: body.trim() || undefined,
          linkUrl: linkUrl.trim() || undefined,
        },
      });
      setMsg("Notification sent.");
      setTitle("");
      setBody("");
      setLinkUrl("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to send.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Send notification</h1>
            <p className="mt-2 text-muted-foreground">Notify a partner or broadcast to all.</p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <form className="mt-8 rounded-xl border bg-card p-6 space-y-4" onSubmit={handleSend}>
          <div>
            <Label>Recipient</Label>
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
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div>
            <Label>Body (optional)</Label>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
          </div>
          <div>
            <Label>Link URL (optional)</Label>
            <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
          </div>
          <div>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy ? "Sending…" : "Send notification"}
            </Button>
            {msg && <p className="mt-2 text-sm text-muted-foreground">{msg}</p>}
          </div>
        </form>
      </div>
    </div>
  );
}
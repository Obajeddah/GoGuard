import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listMyNotifications, markNotificationRead, markAllNotificationsRead } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/growth/notifications")({
  head: () =>
    pageSeo({
      title: "Notifications · GoGuard",
      description: "Your Growth Partner notifications.",
      path: "/growth/notifications",
      noindex: true,
    }),
  component: GrowthNotifications,
});

interface Notification {
  id: string;
  title: string;
  body: string | null;
  notification_type: string;
  is_read: boolean;
  link_url: string | null;
  created_at: string;
}

function GrowthNotifications() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listMyNotifications);
  const markFn = useServerFn(markNotificationRead);
  const markAllFn = useServerFn(markAllNotificationsRead);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: notifications, isLoading } = useQuery<Notification[]>({
    queryKey: ["my-notifications"],
    refetchInterval: 30000,
    queryFn: async () => {
      try {
        return (await listFn()) as Notification[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleMarkRead = async (id: string) => {
    try {
      await markFn({ data: { id } });
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    } catch (e) {
      console.error("Mark read failed", e);
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllFn();
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    } catch (e) {
      console.error("Mark all failed", e);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const list = notifications ?? [];
  const unread = list.filter((n) => !n.is_read).length;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Notifications</h1>
            <p className="mt-2 text-muted-foreground">
              {unread > 0 ? `${unread} unread` : "All caught up."}
            </p>
          </div>
          <div className="flex gap-2">
            {unread > 0 && (
              <Button variant="outline" size="sm" onClick={handleMarkAll}>
                Mark all read
              </Button>
            )}
            <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
              Back to dashboard
            </Button>
          </div>
        </div>

        <div className="mt-8 space-y-3">
          {list.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 ${n.is_read ? "bg-card" : "bg-card border-primary/40"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{n.title}</p>
                  {n.body && <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {new Date(n.created_at).toLocaleString("en-NG")}
                  </p>
                </div>
                {!n.is_read && (
                  <Button size="sm" variant="outline" onClick={() => handleMarkRead(n.id)}>
                    Mark read
                  </Button>
                )}
              </div>
              {n.link_url && (
                <a href={n.link_url} className="mt-2 block text-xs text-primary underline">
                  Open →
                </a>
              )}
            </div>
          ))}
          {list.length === 0 && (
            <p className="text-muted-foreground">No notifications yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
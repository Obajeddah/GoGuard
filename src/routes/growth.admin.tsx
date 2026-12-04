import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  listMarketers,
  approveMarketer,
  suspendMarketer,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Untyped client for marketer_profiles (not in generated types).
function marketerDb() {
  return (supabase as any);
}

export const Route = createFileRoute("/growth/admin")({
  head: () =>
    pageSeo({
      title: "Manage partners · GoGuard",
      description: "Admin panel for managing Growth Partners.",
      path: "/growth/admin",
      noindex: true,
    }),
  component: GrowthAdmin,
});

interface MarketerRow {
  id: string;
  user_id: string;
  marketer_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  status: string;
  created_at: string;
  schools_acquired: number;
}

function GrowthAdmin() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const approve = useServerFn(approveMarketer);
  const suspend = useServerFn(suspendMarketer);
  const listFn = useServerFn(listMarketers);

  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "suspended">("pending");
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [suspendReason, setSuspendReason] = useState<Record<string, string>>({});

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: marketers, isLoading } = useQuery({
    queryKey: ["admin-marketers", filter],
    queryFn: async (): Promise<MarketerRow[]> => {
      const result = await listFn({ data: { status: filter } });
      return (result ?? []) as MarketerRow[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleApprove = async (id: string) => {
    setActionBusy(id);
    try {
      await approve({ data: { marketerProfileId: id } });
      queryClient.invalidateQueries({ queryKey: ["admin-marketers"] });
    } catch (e) {
      console.error("Approve failed", e);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSuspend = async (id: string) => {
    setActionBusy(id);
    try {
      await suspend({
        data: { marketerProfileId: id, reason: suspendReason[id] || "" },
      });
      queryClient.invalidateQueries({ queryKey: ["admin-marketers"] });
    } catch (e) {
      console.error("Suspend failed", e);
    } finally {
      setActionBusy(null);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <h1 className="text-3xl font-bold">Manage Growth Partners</h1>
        <p className="mt-2 text-muted-foreground">
          Review and approve marketer registrations.
        </p>
        <div className="mt-4 flex gap-3">
          <a href="/growth/admin/commission" className="text-sm text-primary underline">
            Commission config →
          </a>
          <a href="/growth/admin/payouts" className="text-sm text-primary underline">
            Payout requests →
          </a>
        </div>

        {/* Filter tabs */}
        <div className="mt-6 flex gap-2">
          {(["pending", "approved", "suspended", "all"] as const).map((f) => (
            <Button
              key={f}
              variant={filter === f ? "default" : "outline"}
              size="sm"
              onClick={() => setFilter(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </Button>
          ))}
        </div>

        {/* Marketers table */}
        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer ID</th>
                <th className="py-3 px-4 text-left font-medium">Name</th>
                <th className="py-3 px-4 text-left font-medium">Email</th>
                <th className="py-3 px-4 text-left font-medium">Phone</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Schools</th>
                <th className="py-3 px-4 text-left font-medium">Registered</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(marketers ?? []).map((m) => (
                <tr key={m.id} className="border-t">
                  <td className="py-3 px-4 font-mono text-xs">{m.marketer_id}</td>
                  <td className="py-3 px-4 font-medium">{m.full_name}</td>
                  <td className="py-3 px-4">{m.email}</td>
                  <td className="py-3 px-4">{m.phone ?? "—"}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        m.status === "approved"
                          ? "bg-green-100 text-green-800"
                          : m.status === "pending"
                            ? "bg-amber-100 text-amber-800"
                            : m.status === "suspended"
                              ? "bg-red-100 text-red-800"
                              : "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {m.status}
                    </span>
                  </td>
                  <td className="py-3 px-4">{m.schools_acquired}</td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {new Date(m.created_at).toLocaleDateString("en-NG")}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex gap-2">
                      {m.status === "pending" && (
                        <Button
                          size="sm"
                          onClick={() => handleApprove(m.id)}
                          disabled={actionBusy === m.id}
                        >
                          {actionBusy === m.id ? "…" : "Approve"}
                        </Button>
                      )}
                      {m.status === "approved" && (
                        <>
                          <Input
                            placeholder="Reason (optional)"
                            value={suspendReason[m.id] ?? ""}
                            onChange={(e) =>
                              setSuspendReason((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            className="h-8 w-32 text-xs"
                          />
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleSuspend(m.id)}
                            disabled={actionBusy === m.id}
                          >
                            {actionBusy === m.id ? "…" : "Suspend"}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {(marketers ?? []).length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-muted-foreground">
                    No marketers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
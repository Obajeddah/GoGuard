import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  listAllCommissions,
  approveCommission,
  markCommissionPaid,
  clawbackCommission,
  listMarketers,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { toCsv, downloadCsv } from "@/lib/csv";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/growth/admin/commissions")({
  head: () =>
    pageSeo({
      title: "Commissions · GoGuard",
      description: "Admin view of commission ledger.",
      path: "/growth/admin/commissions",
      noindex: true,
    }),
  component: AdminCommissions,
});

interface Commission {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  marketer_email: string;
  organization_id: string | null;
  amount_naira: number;
  commission_type: string;
  status: string;
  payment_reference: string | null;
  notes: string | null;
  created_at: string;
  approved_at: string | null;
  paid_at: string | null;
  clawed_back_at: string | null;
}

function AdminCommissions() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listAllCommissions);
  const approveFn = useServerFn(approveCommission);
  const payFn = useServerFn(markCommissionPaid);
  const clawbackFn = useServerFn(clawbackCommission);

  const [statusFilter, setStatusFilter] = useState("all");
  const [marketerFilter, setMarketerFilter] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [clawbackReason, setClawbackReason] = useState<Record<string, string>>({});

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

  const { data: rows, isLoading } = useQuery<Commission[]>({
    queryKey: ["admin-commissions", statusFilter, marketerFilter],
    queryFn: async () => {
      const result = await listFn({
        data: {
          status: statusFilter as "all" | "pending" | "approved" | "paid" | "clawed_back" | "cancelled",
          marketerId: marketerFilter === "all" ? undefined : marketerFilter,
        },
      });
      return (result ?? []) as Commission[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleApprove = async (id: string) => {
    setBusy(id);
    try {
      await approveFn({ data: { commissionId: id } });
      queryClient.invalidateQueries({ queryKey: ["admin-commissions"] });
    } catch (e) {
      console.error("Approve failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handlePay = async (id: string) => {
    setBusy(id);
    try {
      await payFn({ data: { commissionId: id } });
      queryClient.invalidateQueries({ queryKey: ["admin-commissions"] });
    } catch (e) {
      console.error("Pay failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleClawback = async (id: string) => {
    setBusy(id);
    try {
      await clawbackFn({ data: { commissionId: id, reason: clawbackReason[id] } });
      queryClient.invalidateQueries({ queryKey: ["admin-commissions"] });
    } catch (e) {
      console.error("Clawback failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleExportCsv = () => {
    const data = (rows ?? []).map((r) => ({
      id: r.id,
      marketer: r.marketer_name,
      marketer_code: r.marketer_code,
      marketer_email: r.marketer_email,
      organization_id: r.organization_id,
      amount_naira: r.amount_naira,
      commission_type: r.commission_type,
      status: r.status,
      payment_reference: r.payment_reference,
      created_at: r.created_at,
      approved_at: r.approved_at,
      paid_at: r.paid_at,
      clawed_back_at: r.clawed_back_at,
    }));
    const csv = toCsv(data);
    downloadCsv("commissions.csv", csv);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const list = rows ?? [];

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Commission ledger</h1>
            <p className="mt-2 text-muted-foreground">
              Review and settle Growth Partner commissions.
            </p>
          </div>
          <Button variant="outline" onClick={handleExportCsv}>
            Export CSV
          </Button>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <div>
            <Label className="text-xs">Status</Label>
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {["all", "pending", "approved", "paid", "clawed_back", "cancelled"].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Marketer</Label>
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={marketerFilter}
              onChange={(e) => setMarketerFilter(e.target.value)}
            >
              <option value="all">All</option>
              {(marketers ?? []).map((m: { id: string; full_name: string }) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">Type</th>
                <th className="py-3 px-4 text-left font-medium">Amount</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Date</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="py-3 px-4">
                    <div className="font-medium">{c.marketer_name}</div>
                    <div className="text-xs text-muted-foreground">{c.marketer_code}</div>
                  </td>
                  <td className="py-3 px-4 capitalize">{c.commission_type}</td>
                  <td className="py-3 px-4 font-medium">₦{Number(c.amount_naira).toLocaleString("en-NG")}</td>
                  <td className="py-3 px-4">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{c.status}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {new Date(c.created_at).toLocaleDateString("en-NG")}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.status === "pending" && (
                        <Button size="sm" onClick={() => handleApprove(c.id)} disabled={busy === c.id}>
                          Approve
                        </Button>
                      )}
                      {(c.status === "pending" || c.status === "approved") && (
                        <Button size="sm" variant="outline" onClick={() => handlePay(c.id)} disabled={busy === c.id}>
                          Mark paid
                        </Button>
                      )}
                      {c.status !== "clawed_back" && c.status !== "paid" && (
                        <div className="flex items-center gap-1">
                          <Input
                            className="h-8 w-28 text-xs"
                            placeholder="Reason"
                            value={clawbackReason[c.id] ?? ""}
                            onChange={(e) =>
                              setClawbackReason((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                          />
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleClawback(c.id)}
                            disabled={busy === c.id}
                          >
                            Claw back
                          </Button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">
                    No commissions found.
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
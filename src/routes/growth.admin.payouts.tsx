import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listAllPayouts, approvePayout, markPayoutPaid, rejectPayout, retryPayoutTransfer } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/growth/admin/payouts")({
  head: () =>
    pageSeo({
      title: "Payout requests · GoGuard",
      description: "Manage marketer payout requests.",
      path: "/growth/admin/payouts",
      noindex: true,
    }),
  component: PayoutsPage,
});

interface PayoutRow {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  marketer_email: string;
  amount_naira: number;
  status: string;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  notes: string | null;
  admin_notes: string | null;
  requested_at: string;
  reviewed_at: string | null;
  paid_at: string | null;
  transfer_status: string | null;
  transfer_error: string | null;
  transfer_reference: string | null;
}

function PayoutsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listAllPayouts);
  const approveFn = useServerFn(approvePayout);
  const paidFn = useServerFn(markPayoutPaid);
  const rejectFn = useServerFn(rejectPayout);
  const retryFn = useServerFn(retryPayoutTransfer);

  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "paid" | "rejected">("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [transferMsg, setTransferMsg] = useState<Record<string, string>>({});

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: payouts, isLoading } = useQuery({
    queryKey: ["admin-payouts", filter],
    queryFn: async () => {
      const result = await listFn({ data: { status: filter } });
      return (result ?? []) as PayoutRow[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleApprove = async (id: string) => {
    setBusy(id);
    setTransferMsg((prev) => ({ ...prev, [id]: "" }));
    try {
      const result = (await approveFn({ data: { payoutId: id } })) as {
        transferStatus?: string;
        message?: string;
      };
      setTransferMsg((prev) => ({ ...prev, [id]: result?.message ?? "Approved." }));
      queryClient.invalidateQueries({ queryKey: ["admin-payouts"] });
    } catch (e) {
      console.error("Approve failed", e);
      setTransferMsg((prev) => ({ ...prev, [id]: e instanceof Error ? e.message : "Approve failed." }));
    } finally {
      setBusy(null);
    }
  };

  const handleRetry = async (id: string) => {
    setBusy(id);
    try {
      const result = (await retryFn({ data: { payoutId: id } })) as { message?: string };
      setTransferMsg((prev) => ({ ...prev, [id]: result?.message ?? "Refreshed." }));
      queryClient.invalidateQueries({ queryKey: ["admin-payouts"] });
    } catch (e) {
      console.error("Retry failed", e);
      setTransferMsg((prev) => ({ ...prev, [id]: e instanceof Error ? e.message : "Retry failed." }));
    } finally {
      setBusy(null);
    }
  };

  const handleMarkPaid = async (id: string) => {
    setBusy(id);
    try {
      await paidFn({ data: { payoutId: id } });
      queryClient.invalidateQueries({ queryKey: ["admin-payouts"] });
    } catch (e) {
      console.error("Mark paid failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusy(id);
    try {
      await rejectFn({ data: { payoutId: id, adminNotes: rejectNotes[id] } });
      queryClient.invalidateQueries({ queryKey: ["admin-payouts"] });
    } catch (e) {
      console.error("Reject failed", e);
    } finally {
      setBusy(null);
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
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold">Payout requests</h1>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>
        <p className="mt-2 text-muted-foreground">Review and process marketer payout requests.</p>

        <div className="mt-6 flex gap-2">
          {(["pending", "approved", "paid", "rejected", "all"] as const).map((f) => (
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

        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">Amount (₦)</th>
                <th className="py-3 px-4 text-left font-medium">Bank details</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Requested</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(payouts ?? []).map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-3 px-4">
                    <div className="font-medium">{p.marketer_name}</div>
                    <div className="text-xs text-muted-foreground">{p.marketer_code}</div>
                  </td>
                  <td className="py-3 px-4 font-semibold">{p.amount_naira.toLocaleString()}</td>
                  <td className="py-3 px-4 text-xs">
                    <div>{p.bank_name ?? "-"}</div>
                    <div>{p.bank_account_number ?? "-"}</div>
                    <div>{p.bank_account_name ?? "-"}</div>
                    {p.transfer_status && (
                      <div className="mt-1 font-medium">Transfer: {p.transfer_status}</div>
                    )}
                    {p.transfer_error && (
                      <div className="mt-1 text-red-600">{p.transfer_error}</div>
                    )}
                    {transferMsg[p.id] && (
                      <div className="mt-1 text-muted-foreground">{transferMsg[p.id]}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        p.status === "paid"
                          ? "bg-green-100 text-green-800"
                          : p.status === "approved"
                            ? "bg-blue-100 text-blue-800"
                            : p.status === "pending"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-800"
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {new Date(p.requested_at).toLocaleDateString("en-NG")}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex gap-2 items-center">
                      {p.status === "pending" && (
                        <>
                          <Button size="sm" onClick={() => handleApprove(p.id)} disabled={busy === p.id}>
                            {busy === p.id ? "…" : "Approve and pay"}
                          </Button>
                          <Input
                            placeholder="Reject reason"
                            value={rejectNotes[p.id] ?? ""}
                            onChange={(e) =>
                              setRejectNotes((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            className="h-8 w-28 text-xs"
                          />
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleReject(p.id)}
                            disabled={busy === p.id}
                          >
                            Reject
                          </Button>
                        </>
                      )}
                      {p.status === "approved" && (
                        <div className="flex flex-col gap-2">
                          {(p.transfer_status === "failed" ||
                            p.transfer_status === "pending" ||
                            p.transfer_status === "otp" ||
                            !p.transfer_status) && (
                            <Button size="sm" variant="outline" onClick={() => handleRetry(p.id)} disabled={busy === p.id}>
                              {busy === p.id ? "…" : "Retry transfer"}
                            </Button>
                          )}
                          <Button size="sm" onClick={() => handleMarkPaid(p.id)} disabled={busy === p.id}>
                            {busy === p.id ? "…" : "Mark paid"}
                          </Button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {(payouts ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">
                    No payout requests found.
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
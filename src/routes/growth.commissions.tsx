import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listMyCommissions } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/growth/commissions")({
  head: () =>
    pageSeo({
      title: "Commissions · GoGuard",
      description: "Your commission ledger.",
      path: "/growth/commissions",
      noindex: true,
    }),
  component: GrowthCommissions,
});

interface Commission {
  id: string;
  amount_naira: number;
  commission_type: string;
  status: string;
  notes: string | null;
  created_at: string;
}

function GrowthCommissions() {
  const navigate = useNavigate();
  const listFn = useServerFn(listMyCommissions);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: commissions, isLoading } = useQuery<Commission[]>({
    queryKey: ["my-commissions"],
    queryFn: async () => {
      try {
        return (await listFn()) as Commission[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const rows = commissions ?? [];
  const total = rows.reduce((s, c) => s + (c.amount_naira ?? 0), 0);
  const pending = rows.filter((c) => c.status === "pending").reduce((s, c) => s + c.amount_naira, 0);
  const paid = rows.filter((c) => c.status === "paid").reduce((s, c) => s + c.amount_naira, 0);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Commission ledger</h1>
            <p className="mt-2 text-muted-foreground">
              Track your earned commissions across schools.
            </p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
            Back to dashboard
          </Button>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Total earned</p>
            <p className="mt-1 text-2xl font-bold">₦{total.toLocaleString("en-NG")}</p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Pending</p>
            <p className="mt-1 text-2xl font-bold">₦{pending.toLocaleString("en-NG")}</p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Paid</p>
            <p className="mt-1 text-2xl font-bold">₦{paid.toLocaleString("en-NG")}</p>
          </div>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Date</th>
                <th className="py-3 px-4 text-left font-medium">Type</th>
                <th className="py-3 px-4 text-left font-medium">Amount</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="py-3 px-4 text-muted-foreground">
                    {new Date(c.created_at).toLocaleDateString("en-NG")}
                  </td>
                  <td className="py-3 px-4 capitalize">{c.commission_type}</td>
                  <td className="py-3 px-4 font-medium">₦{Number(c.amount_naira).toLocaleString("en-NG")}</td>
                  <td className="py-3 px-4">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{c.status}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">{c.notes ?? "—"}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    No commissions yet.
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
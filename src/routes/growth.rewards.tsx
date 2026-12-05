import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listMySchoolSizeRewards } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/growth/rewards")({
  head: () =>
    pageSeo({
      title: "School size rewards · GoGuard",
      description: "Pupil-count bonus rewards.",
      path: "/growth/rewards",
      noindex: true,
    }),
  component: GrowthRewards,
});

interface Reward {
  id: string;
  school_name: string;
  pupil_count: number;
  reward_tier: string | null;
  reward_amount_naira: number;
  status: string;
  created_at: string;
}

function GrowthRewards() {
  const navigate = useNavigate();
  const listFn = useServerFn(listMySchoolSizeRewards);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: rewards, isLoading } = useQuery<Reward[]>({
    queryKey: ["my-rewards"],
    queryFn: async () => {
      try {
        return (await listFn()) as Reward[];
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
      <div className="relative flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const list = rewards ?? [];
  const total = list.reduce((s, r) => s + (r.reward_amount_naira ?? 0), 0);

  return (
    <div className="relative">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold">School size rewards</h1>
            <p className="mt-2 text-muted-foreground">Pupil-count bonus rewards earned.</p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
            Back to dashboard
          </Button>
        </div>

        <div className="mt-6 glass rounded-3xl p-6">
          <p className="text-sm text-muted-foreground">Total reward value</p>
          <p className="mt-1 text-2xl font-bold">₦{total.toLocaleString("en-NG")}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Approved rewards are credited to your pending commission, so they can be withdrawn from the Wallet once an admin approves them.
          </p>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">School</th>
                <th className="py-3 px-4 text-left font-medium">Pupils</th>
                <th className="py-3 px-4 text-left font-medium">Tier</th>
                <th className="py-3 px-4 text-left font-medium">Amount</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-3 px-4 font-medium">{r.school_name}</td>
                  <td className="py-3 px-4">{r.pupil_count}</td>
                  <td className="py-3 px-4">{r.reward_tier ?? "-"}</td>
                  <td className="py-3 px-4 font-medium">₦{Number(r.reward_amount_naira).toLocaleString("en-NG")}</td>
                  <td className="py-3 px-4">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.status}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString("en-NG")}
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">
                    No rewards yet.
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
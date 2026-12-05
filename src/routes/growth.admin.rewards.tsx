import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  listAllSchoolSizeRewards,
  createSchoolSizeReward,
  updateSchoolSizeRewardStatus,
  listMarketers,
  listMarketerSchools,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/growth/admin/rewards")({
  head: () =>
    pageSeo({
      title: "School size rewards · GoGuard",
      description: "Admin management of pupil-count bonus rewards.",
      path: "/growth/admin/rewards",
      noindex: true,
    }),
  component: AdminRewards,
});

interface Reward {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  school_name: string;
  pupil_count: number;
  reward_tier: string | null;
  reward_amount_naira: number;
  status: string;
  created_at: string;
}

function AdminRewards() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listAllSchoolSizeRewards);
  const createFn = useServerFn(createSchoolSizeReward);
  const statusFn = useServerFn(updateSchoolSizeRewardStatus);

  const [marketerId, setMarketerId] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [pupilCount, setPupilCount] = useState("");
  const [tier, setTier] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const schoolsQuery = useQuery({
    queryKey: ["admin-reward-schools", marketerId],
    queryFn: async () => {
      if (!marketerId) return [];
      try {
        return await listMarketerSchools({ data: { marketerId } });
      } catch {
        return [];
      }
    },
    enabled: !!marketerId,
  });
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

  const { data: rewards, isLoading } = useQuery<Reward[]>({
    queryKey: ["admin-rewards"],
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await createFn({
        data: {
          marketerId,
          organizationId: organizationId || undefined,
          pupilCount: Number(pupilCount),
          rewardTier: tier.trim() || undefined,
          rewardAmountNaira: Number(amount),
        },
      });
      setMsg("Reward created.");
      setPupilCount("");
      setTier("");
      setAmount("");
      setOrganizationId("");
      queryClient.invalidateQueries({ queryKey: ["admin-rewards"] });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to create.");
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (id: string, status: "pending" | "approved" | "paid" | "cancelled") => {
    setActionBusy(id);
    try {
      await statusFn({ data: { rewardId: id, status } });
      queryClient.invalidateQueries({ queryKey: ["admin-rewards"] });
    } catch (e) {
      console.error("Status update failed", e);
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
            <h1 className="font-display text-3xl font-bold">School size rewards</h1>
            <p className="mt-2 text-muted-foreground">Manage pupil-count bonus rewards.</p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <form className="mt-8 glass rounded-3xl p-6 grid gap-4 sm:grid-cols-2" onSubmit={handleCreate}>
          <div>
            <Label>Marketer</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={marketerId}
              onChange={(e) => {
                setMarketerId(e.target.value);
                setOrganizationId("");
              }}
              required
            >
              <option value="">Select marketer</option>
              {(marketers ?? []).map((m: { id: string; full_name: string }) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>School (the partner's acquired school)</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
              required
              disabled={!marketerId || (schoolsQuery.data ?? []).length === 0}
            >
              <option value="">
                {(schoolsQuery.data ?? []).length === 0
                  ? "No schools for this partner"
                  : "Select school"}
              </option>
              {(schoolsQuery.data ?? []).map((s: { id: string; name: string }) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Pupil count</Label>
            <Input type="number" value={pupilCount} onChange={(e) => setPupilCount(e.target.value)} required />
          </div>
          <div>
            <Label>Reward tier (optional)</Label>
            <Input value={tier} onChange={(e) => setTier(e.target.value)} />
          </div>
          <div>
            <Label>Reward amount (₦)</Label>
            <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy || !marketerId || !organizationId}>
              {busy ? "Creating…" : "Create reward"}
            </Button>
            {msg && <p className="mt-2 text-sm text-muted-foreground">{msg}</p>}
          </div>
        </form>

        <div className="mt-8 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">School</th>
                <th className="py-3 px-4 text-left font-medium">Pupils</th>
                <th className="py-3 px-4 text-left font-medium">Tier</th>
                <th className="py-3 px-4 text-left font-medium">Amount</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(rewards ?? []).map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-3 px-4">
                    <div className="font-medium">{r.marketer_name}</div>
                    <div className="text-xs text-muted-foreground">{r.marketer_code}</div>
                  </td>
                  <td className="py-3 px-4">{r.school_name}</td>
                  <td className="py-3 px-4">{r.pupil_count}</td>
                  <td className="py-3 px-4">{r.reward_tier ?? "-"}</td>
                  <td className="py-3 px-4 font-medium">₦{Number(r.reward_amount_naira).toLocaleString("en-NG")}</td>
                  <td className="py-3 px-4">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.status}</span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex gap-2">
                      {r.status === "pending" && (
                        <Button size="sm" onClick={() => handleStatus(r.id, "approved")} disabled={actionBusy === r.id}>
                          Approve
                        </Button>
                      )}
                      {(r.status === "pending" || r.status === "approved") && (
                        <Button size="sm" variant="outline" onClick={() => handleStatus(r.id, "paid")} disabled={actionBusy === r.id}>
                          Mark paid
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {(rewards ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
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
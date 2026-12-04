import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { getCommissionConfig, updateCommissionConfig } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/growth/admin/commission")({
  head: () =>
    pageSeo({
      title: "Commission config · GoGuard",
      description: "Configure commission rates for Growth Partners.",
      path: "/growth/admin/commission",
      noindex: true,
    }),
  component: CommissionConfigPage,
});

function CommissionConfigPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getConfig = useServerFn(getCommissionConfig);
  const updateConfig = useServerFn(updateCommissionConfig);

  const [newSchoolCommission, setNewSchoolCommission] = useState("");
  const [renewalPercent, setRenewalPercent] = useState("");
  const [minimumPayout, setMinimumPayout] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: config, isLoading } = useQuery({
    queryKey: ["commission-config"],
    queryFn: async () => {
      try {
        return await getConfig();
      } catch {
        return null;
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  useEffect(() => {
    if (config) {
      const c = config as Record<string, unknown>;
      setNewSchoolCommission(String(c["newSchoolCommissionNaira"] ?? 5000));
      setRenewalPercent(String(c["renewalCommissionPercent"] ?? 0.1));
      setMinimumPayout(String(c["minimumPayoutNaira"] ?? 5000));
    }
  }, [config]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateConfig({
        data: {
          newSchoolCommissionNaira: Number(newSchoolCommission),
          renewalCommissionPercent: Number(renewalPercent),
          minimumPayoutNaira: Number(minimumPayout),
        },
      });
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["commission-config"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update config.");
    } finally {
      setBusy(false);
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
      <div className="mx-auto max-w-2xl px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Commission configuration</h1>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>
        <p className="mt-2 text-muted-foreground">
          Adjust commission rates for Growth Partners. Changes are audited.
        </p>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="newSchoolCommission">New school commission (₦)</Label>
            <Input
              id="newSchoolCommission"
              type="number"
              value={newSchoolCommission}
              onChange={(e) => setNewSchoolCommission(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Flat amount paid when a marketer acquires a new school that pays.
            </p>
          </div>
          <div>
            <Label htmlFor="renewalPercent">Renewal commission (%)</Label>
            <Input
              id="renewalPercent"
              type="number"
              step="0.01"
              value={renewalPercent}
              onChange={(e) => setRenewalPercent(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Percentage of payment amount paid on renewals (0.1 = 10%).
            </p>
          </div>
          <div>
            <Label htmlFor="minimumPayout">Minimum payout (₦)</Label>
            <Input
              id="minimumPayout"
              type="number"
              value={minimumPayout}
              onChange={(e) => setMinimumPayout(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Minimum amount a marketer must accumulate before requesting a payout.
            </p>
          </div>

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
          )}
          {saved && (
            <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
              Configuration updated successfully.
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? "Saving…" : "Save configuration"}
          </Button>
        </form>
      </div>
    </div>
  );
}
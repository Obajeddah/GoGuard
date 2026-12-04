import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listReferralCodes, createReferralCode, revokeReferralCode, listMarketers } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/growth/admin/referrals")({
  head: () =>
    pageSeo({ title: "Referral codes · GoGuard", description: "Manage secondary referral codes.", path: "/growth/admin/referrals", noindex: true }),
  component: GrowthAdminReferrals,
});

interface MarketerRow {
  id: string;
  full_name: string;
  marketer_id: string;
}

interface RefCode {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  code: string;
  is_primary: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

function GrowthAdminReferrals() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listReferralCodes);
  const createFn = useServerFn(createReferralCode);
  const revokeFn = useServerFn(revokeReferralCode);
  const listMarketersFn = useServerFn(listMarketers);

  const [marketerId, setMarketerId] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });
  const { data: marketers } = useQuery({
    queryKey: ["admin-marketers-all"],
    queryFn: async () => (await listMarketersFn({ data: { status: "all" } })) as MarketerRow[],
    enabled: !!session,
  });
  const { data: codes, isLoading } = useQuery({
    queryKey: ["admin-referral-codes"],
    queryFn: async (): Promise<RefCode[]> => {
      const result = await listFn({ data: {} });
      return (result ?? []) as RefCode[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleCreate = async () => {
    if (!marketerId || !code) return;
    setBusy(true);
    try {
      await createFn({ data: { marketerId, code } });
      setCode("");
      queryClient.invalidateQueries({ queryKey: ["admin-referral-codes"] });
    } catch (e) {
      console.error("Create referral code failed", e);
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await revokeFn({ data: { codeId: id } });
      queryClient.invalidateQueries({ queryKey: ["admin-referral-codes"] });
    } catch (e) {
      console.error("Revoke failed", e);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <h1 className="text-3xl font-bold">Referral codes</h1>
        <p className="mt-2 text-muted-foreground">Primary + secondary codes per partner.</p>

        <div className="mt-6 rounded-xl border p-4">
          <h2 className="font-semibold mb-3">New secondary code</h2>
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="text-xs text-muted-foreground">Marketer</label>
              <Select value={marketerId} onValueChange={setMarketerId}>
                <SelectTrigger className="w-48"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  {(marketers ?? []).map((m: MarketerRow) => (
                    <SelectItem key={m.id} value={m.id}>{m.full_name} ({m.marketer_id})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs text-muted-foreground">Code</label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <Button onClick={handleCreate} disabled={busy || !marketerId || !code}>
              {busy ? "…" : "Create"}
            </Button>
          </div>
        </div>

        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">Code</th>
                <th className="py-3 px-4 text-left font-medium">Primary</th>
                <th className="py-3 px-4 text-left font-medium">Revoked</th>
                <th className="py-3 px-4 text-left font-medium">Created</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">Loading…</td></tr>}
              {(codes ?? []).map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="py-3 px-4">{c.marketer_name} <span className="text-xs text-muted-foreground">({c.marketer_code})</span></td>
                  <td className="py-3 px-4 font-mono text-xs">{c.code}</td>
                  <td className="py-3 px-4">{c.is_primary ? "Yes" : "No"}</td>
                  <td className="py-3 px-4">{c.revoked_at ? new Date(c.revoked_at).toLocaleDateString("en-NG") : "—"}</td>
                  <td className="py-3 px-4 text-muted-foreground">{new Date(c.created_at).toLocaleDateString("en-NG")}</td>
                  <td className="py-3 px-4">
                    {!c.is_primary && !c.revoked_at && (
                      <Button size="sm" variant="destructive" onClick={() => handleRevoke(c.id)}>Revoke</Button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && (codes ?? []).length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No referral codes.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

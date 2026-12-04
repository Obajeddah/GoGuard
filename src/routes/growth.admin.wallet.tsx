import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listAllWalletTransactions, createWalletTransaction, listMarketers } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/growth/admin/wallet")({
  head: () =>
    pageSeo({ title: "Wallet transactions · GoGuard", description: "Admin wallet ledger.", path: "/growth/admin/wallet", noindex: true }),
  component: GrowthAdminWallet,
});

interface MarketerRow {
  id: string;
  full_name: string;
  marketer_id: string;
}

interface WalletTx {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  transaction_type: string;
  amount_naira: number;
  balance_after_naira: number | null;
  reference_type: string | null;
  description: string | null;
  created_at: string;
}

function GrowthAdminWallet() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listAllWalletTransactions);
  const createFn = useServerFn(createWalletTransaction);
  const listMarketersFn = useServerFn(listMarketers);

  const [filter, setFilter] = useState<string>("all");
  const [marketerId, setMarketerId] = useState<string>("");
  const [txType, setTxType] = useState<string>("credit");
  const [amount, setAmount] = useState<string>("");
  const [desc, setDesc] = useState<string>("");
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
  const { data: txs, isLoading } = useQuery({
    queryKey: ["admin-wallet", filter],
    queryFn: async (): Promise<WalletTx[]> => {
      const result = await listFn({ data: { marketerId: filter === "all" ? undefined : filter } });
      return (result ?? []) as WalletTx[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleCreate = async () => {
    if (!marketerId || !amount) return;
    setBusy(true);
    try {
      await createFn({ data: { marketerId, transactionType: txType as "credit" | "debit" | "adjustment" | "clawback", amountNaira: Number(amount), description: desc || undefined } });
      setAmount("");
      setDesc("");
      queryClient.invalidateQueries({ queryKey: ["admin-wallet"] });
    } catch (e) {
      console.error("Create wallet tx failed", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <h1 className="text-3xl font-bold">Wallet transactions</h1>
        <p className="mt-2 text-muted-foreground">Credit/debit ledger across all partners.</p>

        <div className="mt-6 rounded-xl border p-4">
          <h2 className="font-semibold mb-3">New transaction</h2>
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
            <div>
              <label className="text-xs text-muted-foreground">Type</label>
              <Select value={txType} onValueChange={setTxType}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit</SelectItem>
                  <SelectItem value="debit">Debit</SelectItem>
                  <SelectItem value="adjustment">Adjustment</SelectItem>
                  <SelectItem value="clawback">Clawback</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Amount (₦)</label>
              <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-32" />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs text-muted-foreground">Description</label>
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
            </div>
            <Button onClick={handleCreate} disabled={busy || !marketerId || !amount}>
              {busy ? "…" : "Add"}
            </Button>
          </div>
        </div>

        <div className="mt-4">
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Filter marketer" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All marketers</SelectItem>
              {(marketers ?? []).map((m: MarketerRow) => (
                <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Date</th>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">Type</th>
                <th className="py-3 px-4 text-left font-medium">Amount (₦)</th>
                <th className="py-3 px-4 text-left font-medium">Description</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">Loading…</td></tr>}
              {(txs ?? []).map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="py-3 px-4 text-muted-foreground">{new Date(t.created_at).toLocaleDateString("en-NG")}</td>
                  <td className="py-3 px-4">{t.marketer_name} <span className="text-xs text-muted-foreground">({t.marketer_code})</span></td>
                  <td className="py-3 px-4">{t.transaction_type}</td>
                  <td className="py-3 px-4 font-medium">{t.amount_naira.toLocaleString()}</td>
                  <td className="py-3 px-4">{t.description ?? "—"}</td>
                </tr>
              ))}
              {!isLoading && (txs ?? []).length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No transactions.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

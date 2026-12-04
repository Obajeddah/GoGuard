import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listMyWalletTransactions } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/growth/wallet")({
  head: () =>
    pageSeo({ title: "Wallet · GoGuard", description: "Your wallet transactions.", path: "/growth/wallet", noindex: true }),
  component: GrowthWallet,
});

interface WalletTx {
  id: string;
  transaction_type: string;
  amount_naira: number;
  balance_after_naira: number | null;
  reference_type: string | null;
  description: string | null;
  created_at: string;
}

function GrowthWallet() {
  const navigate = useNavigate();
  const listFn = useServerFn(listMyWalletTransactions);
  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });
  const { data: txs, isLoading } = useQuery({
    queryKey: ["my-wallet"],
    queryFn: async (): Promise<WalletTx[]> => {
      const result = await listFn();
      return (result ?? []) as WalletTx[];
    },
    enabled: !!session,
  });
  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);
  // placeholder for useEffect import
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-3xl font-bold">Wallet</h1>
        <p className="mt-2 text-muted-foreground">Your credit/debit transaction history.</p>
        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Date</th>
                <th className="py-3 px-4 text-left font-medium">Type</th>
                <th className="py-3 px-4 text-left font-medium">Amount (₦)</th>
                <th className="py-3 px-4 text-left font-medium">Balance after</th>
                <th className="py-3 px-4 text-left font-medium">Reference</th>
                <th className="py-3 px-4 text-left font-medium">Description</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">Loading…</td></tr>
              )}
              {(txs ?? []).map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="py-3 px-4 text-muted-foreground">{new Date(t.created_at).toLocaleDateString("en-NG")}</td>
                  <td className="py-3 px-4">{t.transaction_type}</td>
                  <td className="py-3 px-4 font-medium">{t.amount_naira.toLocaleString()}</td>
                  <td className="py-3 px-4">{t.balance_after_naira != null ? t.balance_after_naira.toLocaleString() : "—"}</td>
                  <td className="py-3 px-4 text-xs">{t.reference_type ?? "—"}</td>
                  <td className="py-3 px-4">{t.description ?? "—"}</td>
                </tr>
              ))}
              {!isLoading && (txs ?? []).length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No transactions yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

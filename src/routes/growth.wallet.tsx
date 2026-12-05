import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Landmark, Pencil, Plus, ShieldCheck } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import {
  getPayoutBankAccount,
  listMyWalletTransactions,
  savePayoutBankAccount,
  updateMarketerProfile,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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

interface PayoutBank {
  profileName: string;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  verified: boolean;
}

function maskAccountNumber(value: string | null) {
  if (!value) return "-";
  return `•••• ${value.slice(-4)}`;
}

function GrowthWallet() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listMyWalletTransactions);
  const getBankFn = useServerFn(getPayoutBankAccount);
  const saveBankFn = useServerFn(savePayoutBankAccount);
  const updateProfileFn = useServerFn(updateMarketerProfile);

  const [bankOpen, setBankOpen] = useState(false);
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [editingName, setEditingName] = useState(false);
  const [fullName, setFullName] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const [nameMsg, setNameMsg] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const { data: session, isLoading: sessionLoading } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: bank, isLoading: bankLoading } = useQuery<PayoutBank | null>({
    queryKey: ["payout-bank"],
    queryFn: async () => {
      try {
        return (await getBankFn()) as PayoutBank;
      } catch {
        return null;
      }
    },
    enabled: !!session,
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
    if (!sessionLoading && !session) navigate({ to: "/growth/login" });
  }, [sessionLoading, session, navigate]);

  const openBankDialog = (editName = false) => {
    setBankName(bank?.bankName ?? "");
    setAccountNumber(bank?.accountNumber ?? "");
    setAccountName(bank?.accountName || bank?.profileName || "");
    setFullName(bank?.profileName ?? "");
    setEditingName(editName);
    setSaveError(null);
    setNameError(null);
    setNameMsg(null);
    setBankOpen(true);
  };

  const handleSaveName = async () => {
    setNameBusy(true);
    setNameError(null);
    setNameMsg(null);
    try {
      await updateProfileFn({ data: { fullName } });
      await queryClient.invalidateQueries({ queryKey: ["payout-bank"] });
      await queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
      setSaveError(null);
      setEditingName(false);
      setNameMsg(
        "Profile name updated. Enter the account name exactly as the bank has it, then verify the bank again.",
      );
    } catch (err) {
      setNameError(err instanceof Error ? err.message : "Failed to update your name.");
    } finally {
      setNameBusy(false);
    }
  };

  const handleSaveBank = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaveBusy(true);
    setSaveError(null);
    try {
      await saveBankFn({ data: { bankName, accountNumber, accountName } });
      await queryClient.invalidateQueries({ queryKey: ["payout-bank"] });
      await queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
      setBankOpen(false);
      setSavedMsg("Bank account verified and saved. You can now request a payout.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to verify the bank account.");
    } finally {
      setSaveBusy(false);
    }
  };

  return (
    <div className="relative">
      <div className="mx-auto max-w-5xl px-6 py-12">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold">Wallet</h1>
            <p className="mt-2 text-muted-foreground">
              Your credit/debit transaction history and the bank account your commissions are paid
              into.
            </p>
          </div>
          <Button onClick={() => openBankDialog()}>
            <Plus />
            {bank?.bankName ? "Change bank account" : "Add bank account"}
          </Button>
        </div>

        {/* Payout bank account */}
        <section className="mt-6 rounded-xl border p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-semibold">
                <Landmark className="size-4 text-primary" />
                Payout bank account
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                The account name must match the name on your profile before it is accepted.
              </p>
            </div>
            {!bankLoading &&
              bank?.bankName &&
              (bank.verified ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                  Verified
                </span>
              ) : (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                  Needs verification
                </span>
              ))}
          </div>

          {bankLoading ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading your bank account…</p>
          ) : bank?.bankName ? (
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2">
                <span className="text-muted-foreground">Bank</span>
                <span className="text-right font-medium">{bank.bankName}</span>
              </div>
              <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2">
                <span className="text-muted-foreground">Account number</span>
                <span className="text-right font-medium">{maskAccountNumber(bank.accountNumber)}</span>
              </div>
              <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2">
                <span className="text-muted-foreground">Account name</span>
                <span className="text-right font-medium">{bank.accountName ?? "-"}</span>
              </div>
              <div className="flex items-start justify-between gap-4 py-2">
                <span className="text-muted-foreground">Name on your profile</span>
                <span className="flex items-center gap-2 text-right font-medium">
                  {bank.profileName || "-"}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => openBankDialog(true)}
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                </span>
              </div>
              {!bank.verified && (
                <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  This account is not verified because its name no longer matches your profile name.
                  Verify it again before requesting a payout.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-dashed p-5 text-center">
              <ShieldCheck className="mx-auto size-5 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium">No bank account yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Add a bank account to request payouts. We check the account name against your
                profile name before accepting it.
              </p>
            </div>
          )}

          {savedMsg && (
            <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{savedMsg}</p>
          )}

          <p className="mt-4 text-sm text-muted-foreground">
            Request a payout from{" "}
            <Link to="/growth/dashboard" className="font-medium text-primary underline">
              your dashboard
            </Link>
            .
          </p>
        </section>

        <h2 className="mt-8 font-display text-xl font-bold">Transactions</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border">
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
                  <td className="py-3 px-4">{t.balance_after_naira != null ? t.balance_after_naira.toLocaleString() : "-"}</td>
                  <td className="py-3 px-4 text-xs">{t.reference_type ?? "-"}</td>
                  <td className="py-3 px-4">{t.description ?? "-"}</td>
                </tr>
              ))}
              {!isLoading && (txs ?? []).length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No transactions yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / change bank account */}
      <Dialog open={bankOpen} onOpenChange={setBankOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add bank account</DialogTitle>
            <DialogDescription>
              We only accept an account whose name matches the name on your profile.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Name on your profile</p>
            {editingName ? (
              <div className="mt-2 space-y-2">
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  aria-label="Profile full name"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void handleSaveName()}
                    disabled={nameBusy || fullName.trim().length < 2}
                  >
                    {nameBusy ? "Saving…" : "Save name"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingName(false)}
                    disabled={nameBusy}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{bank?.profileName || "Not set"}</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2"
                  onClick={() => {
                    setFullName(bank?.profileName ?? "");
                    setNameMsg(null);
                    setNameError(null);
                    setEditingName(true);
                  }}
                >
                  <Pencil className="size-3.5" />
                  Edit name
                </Button>
              </div>
            )}
            {nameError && <p className="mt-2 text-xs text-destructive">{nameError}</p>}
            {nameMsg && <p className="mt-2 text-xs text-muted-foreground">{nameMsg}</p>}
          </div>

          <form className="space-y-3" onSubmit={handleSaveBank}>
            <div>
              <Label htmlFor="bank-name">Bank name</Label>
              <Input
                id="bank-name"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. Access Bank"
              />
            </div>
            <div>
              <Label htmlFor="account-number">Account number</Label>
              <Input
                id="account-number"
                required
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="10-digit account number"
              />
            </div>
            <div>
              <Label htmlFor="account-name">Account name</Label>
              <Input
                id="account-name"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Name as it appears on the account"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Must match the name on your profile exactly.
              </p>
            </div>

            {saveError && (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{saveError}</p>
            )}

            <Button type="submit" className="w-full" disabled={saveBusy}>
              {saveBusy ? "Verifying…" : "Verify and save bank"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

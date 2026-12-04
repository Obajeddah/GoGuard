import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";

import { supabase } from "@/integrations/supabase/client";
import {
  getMarketerProfile,
  createMarketerProfile,
  getMarketerReferralInfo,
  getMarketerSchools,
  requestPayout,
  listMyPayouts,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/growth/dashboard")({
  head: () =>
    pageSeo({
      title: "Partner dashboard · GoGuard",
      description: "Your GoGuard Growth Partner dashboard.",
      path: "/growth/dashboard",
      noindex: true,
    }),
  component: GrowthDashboard,
});

function GrowthDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getProfile = useServerFn(getMarketerProfile);
  const createProfile = useServerFn(createMarketerProfile);
  const getReferralInfo = useServerFn(getMarketerReferralInfo);
  const getSchools = useServerFn(getMarketerSchools);
  const requestPayoutFn = useServerFn(requestPayout);
  const listPayoutsFn = useServerFn(listMyPayouts);

  const [copied, setCopied] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMsg, setPayoutMsg] = useState<string | null>(null);

  const { data: session, isLoading: sessionLoading } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ["marketer-profile"],
    queryFn: async () => {
      try {
        return await getProfile();
      } catch {
        return null;
      }
    },
    enabled: !!session,
  });

  const { data: referralInfo, isLoading: referralLoading } = useQuery({
    queryKey: ["marketer-referral-info"],
    queryFn: async () => {
      try {
        return await getReferralInfo();
      } catch {
        return null;
      }
    },
    enabled: !!session && !!profile,
  });

  const { data: schools, isLoading: schoolsLoading } = useQuery({
    queryKey: ["marketer-schools"],
    queryFn: async () => {
      try {
        return await getSchools();
      } catch {
        return [];
      }
    },
    enabled: !!session && !!profile,
  });

  const { data: payouts, isLoading: payoutsLoading } = useQuery({
    queryKey: ["marketer-payouts"],
    queryFn: async () => {
      try {
        return await listPayoutsFn();
      } catch {
        return [];
      }
    },
    enabled: !!session && !!profile,
  });

  const handleRequestPayout = async () => {
    setPayoutBusy(true);
    setPayoutMsg(null);
    try {
      await requestPayoutFn({ data: { amountNaira: Number(payoutAmount) } });
      setPayoutMsg("Payout request submitted successfully.");
      setPayoutAmount("");
      queryClient.invalidateQueries({ queryKey: ["marketer-payouts"] });
      queryClient.invalidateQueries({ queryKey: ["marketer-referral-info"] });
    } catch (e) {
      setPayoutMsg(e instanceof Error ? e.message : "Failed to request payout.");
    } finally {
      setPayoutBusy(false);
    }
  };

  // Create profile if it doesn't exist yet
  useEffect(() => {
    if (session && !profileLoading && !profile) {
      createProfile()
        .then(() => queryClient.invalidateQueries({ queryKey: ["marketer-profile"] }))
        .catch((e) => console.error("[dashboard] profile creation failed", e));
    }
  }, [session, profile, profileLoading, createProfile, queryClient]);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!sessionLoading && !session) {
      navigate({ to: "/growth/login" });
    }
  }, [sessionLoading, session, navigate]);

  if (sessionLoading || profileLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const handleCopyLink = async () => {
    if (referralInfo?.referralLink) {
      await navigator.clipboard.writeText(referralInfo.referralLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Partner dashboard</h1>
            <p className="mt-2 text-muted-foreground">
              Welcome to your Growth Partner dashboard.
            </p>
            <div className="mt-4 flex gap-4">
              <a href="/growth/profile" className="text-sm text-primary underline">
                Edit your profile →
              </a>
              <a href="/growth/pipeline" className="text-sm text-primary underline">
                School pipeline →
              </a>
              <a href="/growth/commissions" className="text-sm text-primary underline">
                Commissions →
              </a>
              <a href="/growth/tasks" className="text-sm text-primary underline">
                Tasks →
              </a>
              <a href="/growth/notifications" className="text-sm text-primary underline">
                Notifications →
              </a>
              <a href="/growth/rewards" className="text-sm text-primary underline">
                School rewards →
              </a>
              <a href="/growth/wallet" className="text-sm text-primary underline">
                Wallet →
              </a>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate({ to: "/growth/login" });
            }}
          >
            Sign out
          </Button>
        </div>

        {/* Stats cards */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Marketer ID</p>
            <p className="mt-1 text-2xl font-bold">
              {(profile as { marketer_id?: string })?.marketer_id ?? "—"}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Status</p>
            <p className="mt-1 text-2xl font-bold capitalize">
              {(profile as { status?: string })?.status ?? "Pending"}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Schools acquired</p>
            <p className="mt-1 text-2xl font-bold">
              {referralInfo?.schoolsAcquired ?? 0}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Pending commission</p>
            <p className="mt-1 text-2xl font-bold">
              ₦{(referralInfo?.pendingCommissionNaira ?? 0).toLocaleString("en-NG")}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Total paid</p>
            <p className="mt-1 text-2xl font-bold">
              ₦{((profile as { total_paid_naira?: number })?.total_paid_naira ?? 0).toLocaleString("en-NG")}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <p className="text-sm text-muted-foreground">Performance tier</p>
            <p className="mt-1 text-2xl font-bold capitalize">
              {(profile as { performance_tier?: string })?.performance_tier ?? "standard"}
            </p>
          </div>
        </div>

        {/* Pending approval notice */}
        {profile?.status === "pending" && (
          <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-6">
            <p className="font-medium text-amber-800">Pending approval</p>
            <p className="mt-1 text-sm text-amber-700">
              Your account is pending admin approval. You'll be notified when approved.
            </p>
          </div>
        )}

        {/* Referral section */}
        {referralInfo && (
          <div className="mt-8 rounded-xl border bg-card p-6">
            <h2 className="text-xl font-bold">Your referral link & QR code</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Share this link or QR code with schools. When they register using it, they'll be
              attributed to you and you'll earn commission.
            </p>
            <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              {/* QR Code */}
              <div className="flex-shrink-0 rounded-xl border bg-white p-4">
                <QRCodeSVG
                  value={referralInfo.referralLink}
                  size={200}
                  level="M"
                  marginSize={2}
                />
              </div>
              {/* Link + actions */}
              <div className="flex-1 space-y-4">
                <div>
                  <label className="text-sm font-medium">Referral code</label>
                  <p className="mt-1 text-2xl font-bold font-mono tracking-wider">
                    {referralInfo.marketerId}
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium">Referral link</label>
                  <div className="mt-1 flex gap-2">
                    <Input
                      value={referralInfo.referralLink}
                      readOnly
                      className="flex-1 font-mono text-xs"
                    />
                    <Button variant="outline" onClick={handleCopyLink}>
                      {copied ? "Copied!" : "Copy"}
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Schools can either scan the QR code or visit the link above. Both lead to the
                  school registration page with your referral attached.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Schools acquired list */}
        {schools && schools.length > 0 && (
          <div className="mt-8 rounded-xl border bg-card p-6">
            <h2 className="text-xl font-bold">Schools acquired</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">School</th>
                    <th className="py-2 pr-4 font-medium">Plan</th>
                    <th className="py-2 pr-4 font-medium">Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {schools.map((school) => (
                    <tr key={school.id} className="border-b last:border-0">
                      <td className="py-2 pr-4 font-medium">{school.name}</td>
                      <td className="py-2 pr-4 capitalize">{school.plan}</td>
                      <td className="py-2 pr-4 text-muted-foreground">
                        {new Date(school.created_at).toLocaleDateString("en-NG")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {schoolsLoading && (
          <div className="mt-8 text-center text-muted-foreground">Loading schools…</div>
        )}

        {/* Payout section */}
        <div className="mt-8 rounded-xl border bg-card p-6">
          <h2 className="text-xl font-bold">Request payout</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Withdraw your pending commission. Minimum payout: ₦5,000.
          </p>
          <div className="mt-4 flex gap-2 items-end">
            <div className="flex-1">
              <label className="text-sm font-medium">Amount (₦)</label>
              <Input
                type="number"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder="Enter amount"
              />
            </div>
            <Button onClick={handleRequestPayout} disabled={payoutBusy || !payoutAmount}>
              {payoutBusy ? "Submitting…" : "Request payout"}
            </Button>
          </div>
          {payoutMsg && (
            <p className="mt-2 text-sm text-muted-foreground">{payoutMsg}</p>
          )}

          {/* Payout history */}
          {payouts && payouts.length > 0 && (
            <div className="mt-6">
              <h3 className="text-lg font-semibold">Payout history</h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">Amount</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Requested</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((p: any) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-medium">₦{Number(p.amount_naira).toLocaleString("en-NG")}</td>
                        <td className="py-2 pr-4 capitalize">{p.status}</td>
                        <td className="py-2 pr-4 text-muted-foreground">
                          {new Date(p.requested_at).toLocaleDateString("en-NG")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
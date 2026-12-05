import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowUpRight,
  Award,
  Banknote,
  ClipboardList,
  Copy,
  KeyRound,
  LifeBuoy,
  LogOut,
  MessageSquare,
  School,
  Trash2,
  TrendingUp,
  UserRound,
  Wallet,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import {
  getMarketerProfile,
  getMarketerPhotoUrl,
  uploadMarketerPhoto,
  createMarketerProfile,
  getMarketerReferralInfo,
  getMarketerSchools,
  getPayoutBankAccount,
  requestPayout,
  listMyPayouts,
  listMarketerLeaderboard,
  listMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from "@/lib/marketer.functions";
import { closeMyPartnerAccount, sendPartnerSupportRequest } from "@/lib/partner-account.functions";
import { pageSeo } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/photo-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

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

interface Notification {
  id: string;
  title: string;
  body: string | null;
  notification_type: string;
  read_at: string | null;
  link: string | null;
  created_at: string;
}

const QUICK_LINKS = [
  { to: "/growth/pipeline", label: "School pipeline", icon: TrendingUp },
  { to: "/growth/commissions", label: "Commissions", icon: Banknote },
  { to: "/growth/wallet", label: "Wallet", icon: Wallet },
  { to: "/growth/tasks", label: "Tasks", icon: ClipboardList },
  { to: "/growth/rewards", label: "School rewards", icon: Award },
] as const;

function naira(value: number | null | undefined) {
  return `₦${(value ?? 0).toLocaleString("en-NG")}`;
}

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function initialsOf(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GP";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function PartnerAvatar({
  url,
  name,
  className,
}: {
  url: string | null | undefined;
  name: string | null | undefined;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary/10 font-display font-bold text-primary",
        className,
      )}
    >
      {url ? (
        <img
          src={url}
          alt={name ? `${name} profile photo` : "Profile photo"}
          className="size-full object-cover"
        />
      ) : (
        initialsOf(name)
      )}
    </div>
  );
}

function statusPillClass(status: string | undefined) {
  switch (status) {
    case "approved":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "pending":
      return "border-amber-200 bg-amber-50 text-amber-800";
    default:
      return "border-destructive/20 bg-destructive/10 text-destructive";
  }
}

function StatCard({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: typeof Banknote;
  label: string;
  value: string | number;
  note?: string;
}) {
  return (
    <div className="glass rounded-3xl p-5">
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <span className="text-sm">{label}</span>
      </div>
      <p className="mt-3 font-display text-2xl font-bold">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function InfoRow({
  label,
  value,
  capitalize,
}: {
  label: string;
  value: string | null | undefined;
  capitalize?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2.5 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={cn("text-right text-sm font-medium break-words", capitalize && "capitalize")}>
        {value || "-"}
      </span>
    </div>
  );
}

function GrowthDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getProfile = useServerFn(getMarketerProfile);
  const getPhotoUrl = useServerFn(getMarketerPhotoUrl);
  const uploadPhotoFn = useServerFn(uploadMarketerPhoto);
  const createProfile = useServerFn(createMarketerProfile);
  const getReferralInfo = useServerFn(getMarketerReferralInfo);
  const getSchools = useServerFn(getMarketerSchools);
  const getPayoutBankFn = useServerFn(getPayoutBankAccount);
  const requestPayoutFn = useServerFn(requestPayout);
  const listPayoutsFn = useServerFn(listMyPayouts);
  const listNotificationsFn = useServerFn(listMyNotifications);
  const markReadFn = useServerFn(markNotificationRead);
  const markAllReadFn = useServerFn(markAllNotificationsRead);
  const closeAccountFn = useServerFn(closeMyPartnerAccount);
  const sendSupportFn = useServerFn(sendPartnerSupportRequest);

  const [copied, setCopied] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMsg, setPayoutMsg] = useState<string | null>(null);

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportEmail, setSupportEmail] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportStatus, setSupportStatus] = useState<string | null>(null);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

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

  const { data: photo } = useQuery({
    queryKey: ["marketer-photo"],
    queryFn: async () => {
      try {
        return await getPhotoUrl();
      } catch {
        return { url: null as string | null };
      }
    },
    enabled: !!session && !!profile,
  });

  const { data: referralInfo } = useQuery({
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

  const { data: leaderboard } = useQuery({
    queryKey: ["marketer-leaderboard"],
    queryFn: async () => {
      try {
        return await listMarketerLeaderboard();
      } catch {
        return [];
      }
    },
    enabled: !!session && !!profile,
  });

  const { data: payouts } = useQuery({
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

  const { data: payoutBank, isLoading: payoutBankLoading } = useQuery<{
    profileName: string;
    bankName: string | null;
    accountNumber: string | null;
    accountName: string | null;
    verified: boolean;
  } | null>({
    queryKey: ["payout-bank"],
    queryFn: async () => {
      try {
        return await getPayoutBankFn();
      } catch {
        return null;
      }
    },
    enabled: !!session && !!profile,
  });

  const { data: notifications } = useQuery<Notification[]>({
    queryKey: ["my-notifications"],
    refetchInterval: 60000,
    queryFn: async () => {
      try {
        return (await listNotificationsFn()) as Notification[];
      } catch {
        return [];
      }
    },
    enabled: !!session && !!profile,
  });

  const accountEmail = (profile as { email?: string } | null)?.email ?? session?.user.email ?? "";
  const notificationList = notifications ?? [];
  const unreadCount = notificationList.filter((n) => !n.read_at).length;

  useEffect(() => {
    setSupportEmail((current) => current || accountEmail);
  }, [accountEmail]);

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

  const handleCopyLink = async () => {
    if (referralInfo?.referralLink) {
      await navigator.clipboard.writeText(referralInfo.referralLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleOpenNotification = async (notification: Notification) => {
    if (!notification.read_at) {
      try {
        await markReadFn({ data: { id: notification.id } });
        queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
      } catch (error) {
        console.error("[dashboard] mark read failed", error);
      }
    }
    if (notification.link) {
      setNotifOpen(false);
      window.location.assign(notification.link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllReadFn();
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    } catch (error) {
      console.error("[dashboard] mark all read failed", error);
    }
  };

  const handleResetPassword = async () => {
    setResetMsg(null);
    if (!accountEmail) {
      setResetMsg("We couldn't find the email on this account. Ask support for help.");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(accountEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setResetMsg(
      error
        ? "We couldn't send the reset link just now. Try again in a minute."
        : `Reset link sent to ${accountEmail}.`,
    );
  };

  const handleSendSupport = async (event: React.FormEvent) => {
    event.preventDefault();
    setSupportBusy(true);
    setSupportError(null);
    setSupportStatus(null);
    try {
      const result = await sendSupportFn({
        data: {
          name: (profile as { full_name?: string } | null)?.full_name ?? "",
          email: supportEmail,
          message: supportMessage,
        },
      });
      if (result.ok) {
        setSupportStatus("Message sent. Our team will reply to your email.");
        setSupportMessage("");
        setSupportOpen(false);
      } else {
        setSupportError(result.error);
      }
    } catch {
      setSupportError("We could not send your message just now. Please email goguard00@gmail.com directly.");
    } finally {
      setSupportBusy(false);
    }
  };

  const handlePhotoChange = async (dataUrl: string | null) => {
    if (!dataUrl) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await uploadPhotoFn({ data: { photo: dataUrl } });
      queryClient.invalidateQueries({ queryKey: ["marketer-photo"] });
      queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "Could not save that photo.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await closeAccountFn({ data: {} });
      setDeleteOpen(false);
      await supabase.auth.signOut();
      navigate({ to: "/growth/login" });
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Could not close your account just now.");
      setDeleteBusy(false);
    }
  };

  if (sessionLoading || profileLoading) {
    return (
      <div className="relative flex items-center justify-center py-24">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const record = profile as Record<string, unknown> | null;
  const fullName = (record?.["full_name"] as string) ?? "Growth partner";
  const photoUrl = photo?.url ?? null;
  const marketerId = (record?.["marketer_id"] as string) ?? "-";
  const profileStatus = (record?.["status"] as string) ?? "pending";
  const tier = ((record?.["performance_tier"] as string) ?? "standard").replace(/_/g, " ");
  const joined = record?.["created_at"]
    ? new Date(record["created_at"] as string).toLocaleDateString("en-NG", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "-";

  if (profileStatus === "terminated") {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="glass rounded-3xl p-8 text-center">
          <UserRound className="mx-auto size-8 text-muted-foreground" />
          <h1 className="mt-4 font-display text-2xl font-bold">Your partner account is closed</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You deactivated this account, so your dashboard, referral link and commission access
            are off. Your commission and payout records are kept for accounting.
          </p>
          <Button asChild variant="signal" className="mt-6 w-full">
            <a href="mailto:goguard00@gmail.com">Email support to reactivate</a>
          </Button>
          <Button
            variant="outline"
            className="mt-2 w-full"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate({ to: "/growth/login" });
            }}
          >
            <LogOut />
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
        {/* Hero */}
        <section className="glass rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="flex items-center gap-4">
              <PartnerAvatar url={photoUrl} name={fullName} className="size-14 text-lg" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Growth partner
                </p>
                <h1 className="mt-1 font-display text-2xl font-bold sm:text-3xl">{fullName}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-secondary px-2.5 py-1 font-mono">{marketerId}</span>
                  <span
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-medium capitalize",
                      statusPillClass(profileStatus),
                    )}
                  >
                    {profileStatus}
                  </span>
                  <span className="rounded-full border px-2.5 py-1 capitalize text-muted-foreground">
                    {tier} tier
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                className="relative"
                aria-label={
                  unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
                }
                onClick={() => setNotifOpen(true)}
              >
                <MessageSquare />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 text-destructive-foreground">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Button>
              <Button variant="outline" onClick={() => setProfileOpen(true)}>
                <UserRound />
                Profile
              </Button>
            </div>
          </div>
        </section>

        {/* Pending approval notice */}
        {profileStatus === "pending" && (
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <p className="font-medium text-amber-800">Pending approval</p>
            <p className="mt-1 text-sm text-amber-700">
              Your account is pending admin approval. You'll be notified when approved.
            </p>
          </div>
        )}

        {/* Stats */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={TrendingUp}
            label="Schools acquired"
            value={referralInfo?.schoolsAcquired ?? 0}
            note="Added through your referral link"
          />
          <StatCard
            icon={Banknote}
            label="Pending commission"
            value={naira(referralInfo?.pendingCommissionNaira)}
            note="Ready to withdraw"
          />
          <StatCard
            icon={Wallet}
            label="Total paid"
            value={naira(record?.["total_paid_naira"] as number | undefined)}
            note="Payouts settled to you"
          />
          <StatCard
            icon={School}
            label="Lifetime commission"
            value={naira(record?.["total_commission_naira"] as number | undefined)}
            note="Since you joined"
          />
        </div>

        {/* Referral section */}
        {referralInfo && (
          <section className="glass mt-6 rounded-3xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold">Your referral link & QR code</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Share this link or QR code with schools. When they register with it, they're
                  attributed to you and you earn commission.
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              <div className="flex-shrink-0 rounded-2xl border bg-white p-4">
                <QRCodeSVG value={referralInfo.referralLink} size={176} level="M" marginSize={2} />
              </div>
              <div className="w-full flex-1 space-y-4">
                <div>
                  <label className="text-sm font-medium">Referral code</label>
                  <p className="mt-1 font-mono text-2xl font-bold tracking-wider">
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
          </section>
        )}

        {/* Quick links */}
        <section className="glass mt-6 rounded-3xl p-6">
          <h2 className="font-display text-xl font-bold">Quick links</h2>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_LINKS.map((link) => (
              <Button
                key={link.to}
                asChild
                variant="outline"
                className="h-auto justify-between px-4 py-3"
              >
                <Link to={link.to}>
                  <span className="flex items-center gap-2">
                    <link.icon className="size-4 text-primary" />
                    {link.label}
                  </span>
                  <ArrowUpRight className="size-4 text-muted-foreground" />
                </Link>
              </Button>
            ))}
          </div>
        </section>

        {/* Payout section */}
        <section className="glass mt-6 rounded-3xl p-6">
          <h2 className="font-display text-xl font-bold">Request payout</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Withdraw your pending commission. Minimum payout: ₦5,000.
          </p>

          {payoutBankLoading ? (
            <p className="mt-3 text-sm text-muted-foreground">Checking your payout bank account…</p>
          ) : payoutBank?.verified ? (
            <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-sm">
              Paid into {payoutBank.bankName} {payoutBank.accountNumber ? `•••• ${payoutBank.accountNumber.slice(-4)}` : ""} ({payoutBank.accountName}).{" "}
              <Link to="/growth/wallet" className="font-medium text-primary underline">
                Change bank account
              </Link>
            </p>
          ) : (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {payoutBank?.bankName
                ? "Your bank account name no longer matches your profile name. "
                : "Add your bank account before requesting a payout. "}
              <Link to="/growth/wallet" className="font-semibold underline">
                Verify your bank account in Wallet
              </Link>
              .
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="text-sm font-medium" htmlFor="payout-amount">
                Amount (₦)
              </label>
              <Input
                id="payout-amount"
                type="number"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder="Enter amount"
              />
            </div>
            <Button
              onClick={handleRequestPayout}
              disabled={payoutBusy || !payoutAmount || !payoutBank?.verified}
            >
              {payoutBusy ? "Submitting…" : "Request payout"}
            </Button>
          </div>
          {payoutMsg && <p className="mt-2 text-sm text-muted-foreground">{payoutMsg}</p>}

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
                        <td className="py-2 pr-4 font-medium">
                          ₦{Number(p.amount_naira).toLocaleString("en-NG")}
                        </td>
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
        </section>

        {/* Schools acquired list */}
        {schools && schools.length > 0 && (
          <section className="glass mt-6 rounded-3xl p-6">
            <h2 className="font-display text-xl font-bold">Schools acquired</h2>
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
          </section>
        )}

        {schoolsLoading && (
          <p className="mt-6 text-center text-sm text-muted-foreground">Loading schools…</p>
        )}

        {/* Leaderboard */}
        {leaderboard && leaderboard.length > 0 && (
          <section className="glass mt-6 rounded-3xl p-6">
            <h2 className="font-display text-xl font-bold">Top 5 partners</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Rank</th>
                    <th className="py-2 pr-4 font-medium">Partner</th>
                    <th className="py-2 pr-4 font-medium">Marketer ID</th>
                    <th className="py-2 pr-4 font-medium">Schools</th>
                    <th className="py-2 pr-4 font-medium">Tier</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.slice(0, 5).map((m: any) => (
                    <tr
                      key={m.marketer_id}
                      className={cn(
                        "border-b last:border-0",
                        m.marketer_id === marketerId && "bg-primary/5 font-medium",
                      )}
                    >
                      <td className="py-2 pr-4 font-medium">{m.rank}</td>
                      <td className="py-2 pr-4">{m.full_name}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{m.marketer_id}</td>
                      <td className="py-2 pr-4">{m.schools_acquired}</td>
                      <td className="py-2 pr-4 capitalize">{m.performance_tier}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Notifications sheet */}
      <Sheet open={notifOpen} onOpenChange={setNotifOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b p-5 text-left">
            <SheetTitle className="font-display text-xl">Notifications</SheetTitle>
            <SheetDescription>
              {unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up."}
            </SheetDescription>
          </SheetHeader>
          <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
            <p className="text-xs text-muted-foreground">Latest 50 notifications</p>
            {unreadCount > 0 && (
              <Button variant="outline" size="sm" onClick={handleMarkAllRead}>
                Mark all read
              </Button>
            )}
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {notificationList.length === 0 ? (
              <div className="grid place-items-center rounded-2xl border border-dashed p-10 text-center">
                <MessageSquare className="size-6 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">No notifications yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Approvals, commissions and task updates will appear here.
                </p>
              </div>
            ) : (
              notificationList.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => handleOpenNotification(notification)}
                  className={cn(
                    "w-full rounded-2xl border p-4 text-left transition-colors hover:bg-accent/60",
                    notification.read_at
                      ? "border-border/60 bg-muted/40"
                      : "border-primary/40 bg-card",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold">{notification.title}</p>
                    {!notification.read_at && (
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
                    )}
                  </div>
                  {notification.body && (
                    <p className="mt-1 text-sm text-muted-foreground">{notification.body}</p>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {relativeTime(notification.created_at)}
                  </p>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Profile sheet */}
      <Sheet open={profileOpen} onOpenChange={setProfileOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b p-5 text-left">
            <SheetTitle className="font-display text-xl">Your profile</SheetTitle>
            <SheetDescription>Your details, password and account options.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            <div className="flex items-center gap-3">
              <PhotoPicker
                value={photoUrl}
                onChange={handlePhotoChange}
                label="Add photo"
                className="size-16 rounded-full"
              />
              <div className="min-w-0">
                <p className="truncate font-semibold">{fullName}</p>
                <p className="truncate text-xs text-muted-foreground">{accountEmail || "-"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {photoBusy ? "Saving photo..." : "Tap the picture to set your profile photo."}
                </p>
              </div>
            </div>
            {photoError && <p className="text-xs text-destructive">{photoError}</p>}

            <div>
              <h3 className="text-sm font-semibold">Sign-up details</h3>
              <div className="mt-1">
                <InfoRow label="Marketer ID" value={marketerId} />
                <InfoRow label="Status" value={profileStatus} capitalize />
                <InfoRow label="Email" value={accountEmail} />
                <InfoRow label="Phone" value={record?.["phone"] as string | undefined} />
                <InfoRow label="WhatsApp" value={record?.["whatsapp"] as string | undefined} />
                <InfoRow
                  label="Address"
                  value={record?.["residential_address"] as string | undefined}
                />
                <InfoRow
                  label="State / LGA"
                  value={[record?.["state"], record?.["lga"]].filter(Boolean).join(" · ")}
                />
                <InfoRow
                  label="Preferred territory"
                  value={record?.["preferred_territory"] as string | undefined}
                />
                <InfoRow label="Joined" value={joined} />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Account</h3>
              <Button variant="outline" className="w-full justify-start" onClick={handleResetPassword}>
                <KeyRound />
                Reset password
              </Button>
              {resetMsg && <p className="text-xs text-muted-foreground">{resetMsg}</p>}
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setSupportStatus(null);
                  setSupportError(null);
                  setSupportOpen((open) => !open);
                }}
              >
                <LifeBuoy />
                Ask support
              </Button>
              <Button variant="outline" className="w-full justify-start" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="text-destructive" />
                <span className="text-destructive">Deactivate account</span>
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={async () => {
                  await supabase.auth.signOut();
                  navigate({ to: "/growth/login" });
                }}
              >
                <LogOut />
                Sign out
              </Button>
            </div>

            {supportStatus && <p className="text-sm text-emerald-700">{supportStatus}</p>}

            {supportOpen && (
              <form onSubmit={handleSendSupport} className="space-y-3 rounded-2xl border p-4">
                <div>
                  <h3 className="text-sm font-semibold">Message support</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    We send it straight to the GoGuard partner team and reply by email.
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="support-email">
                    Your email
                  </label>
                  <Input
                    id="support-email"
                    type="email"
                    required
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="support-message">
                    How can we help?
                  </label>
                  <Textarea
                    id="support-message"
                    required
                    rows={4}
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder="Tell us what you need help with."
                  />
                </div>
                {supportError && <p className="text-xs text-destructive">{supportError}</p>}
                <Button type="submit" variant="signal" className="w-full" disabled={supportBusy}>
                  {supportBusy ? "Sending…" : "Send to support"}
                </Button>
              </form>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Account deactivation confirmation */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate your partner account?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account is turned off and you are signed out. Your dashboard, referral link and
              commission access stop working. Commission, payout and wallet records stay on file
              for accounting, and your login is not deleted. Contact goguard00@gmail.com to
              reactivate.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
          <AlertDialogFooter>
            {/* On small screens this footer stacks in reverse, so the safe action sits on top. */}
            <AlertDialogAction
              disabled={deleteBusy}
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteAccount();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteBusy ? "Deactivating…" : "Deactivate account"}
            </AlertDialogAction>
            <AlertDialogCancel disabled={deleteBusy}>Keep my account</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

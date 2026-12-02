import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { Check, Copy, Gift } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/form-errors";
import { getReferral, redeemReferralPoint, referralLink } from "@/lib/referral.functions";
import { cn } from "@/lib/utils";

const RULES = [
  "A month counts when the school actually runs the gate or the bus in it. Signing up earns nothing.",
  "Three months of use is one session, and three sessions is one point.",
  "Your own school counts, and so does a school you brought. One school doing three sessions, or three schools doing one each, pays the same point.",
  "A school you brought pays for three sessions once, then it stops. Only Standard and Pro schools count, never Basic.",
  "1 point = one full term free.",
];

const pointsText = (points: number) =>
  `${points.toFixed(2).replace(/\.00$/, "")} ${points === 1 ? "point" : "points"}`;

/**
 * The referral card: the school's own link, what it has earned and the button
 * that turns a point into a free term. Shown in Settings for every
 * administrator, and again in Billing, so nobody has to hunt for it.
 */
export function Referral({ compact = false }: { compact?: boolean }) {
  const load = useServerFn(getReferral);
  const redeem = useServerFn(redeemReferralPoint);
  const client = useQueryClient();
  const [copied, setCopied] = useState(false);

  const referral = useQuery({ queryKey: ["referral"], queryFn: () => load() });
  const code = referral.data?.code ?? "";
  const points = referral.data?.points ?? 0;
  const link = code ? referralLink(code) : "";
  const ownSessions = Math.floor((referral.data?.ownMonths ?? 0) / 3);
  const inviteSessions = Math.floor((referral.data?.inviteMonths ?? 0) / 3);

  const use = useMutation({
    mutationFn: () => redeem(),
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ["referral"] });
      client.invalidateQueries({ queryKey: ["me"] });
      toast.success(`Free term added, running to ${format(new Date(result.until), "d MMMM yyyy")}`);
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success("Referral link copied");
    } catch {
      toast.error("Copy the link manually from the box above.");
    }
  };

  return (
    <section
      className={cn(
        "rounded-3xl border bg-card p-5 sm:p-6",
        compact && "rounded-2xl p-4 sm:p-5",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={cn("flex items-center gap-2 font-bold", compact ? "text-base" : "text-lg")}>
            <Gift className="size-5 text-primary" aria-hidden /> Referrals
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Bring another school and earn free terms on your own plan.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold">
          {pointsText(points)}
        </span>
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={link}
          aria-label="Your referral link"
          onFocus={(e) => e.currentTarget.select()}
          className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm text-muted-foreground"
          placeholder={referral.isLoading ? "Creating your link…" : ""}
        />
        <Button type="button" variant="outline" onClick={copy} disabled={!link}>
          {copied ? <Check /> : <Copy />} Copy link
        </Button>
        <Button
          type="button"
          variant="signal"
          disabled={points < 1 || use.isPending}
          onClick={() => use.mutate()}
        >
          {use.isPending && <GoGuardLoader />} Use 1 point
        </Button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
          <p className="font-medium">Your own use</p>
          <p className="text-xs text-muted-foreground">
            {ownSessions} session{ownSessions === 1 ? "" : "s"} counted at your school. Three is a
            point.
          </p>
        </div>
        <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
          <p className="font-medium">Schools you brought</p>
          <p className="text-xs text-muted-foreground">
            {referral.data?.invited ?? 0} school{(referral.data?.invited ?? 0) === 1 ? "" : "s"} on
            Standard or Pro · {inviteSessions} session{inviteSessions === 1 ? "" : "s"} counted
          </p>
        </div>
      </div>

      {!compact && (
        <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
          {RULES.map((rule) => (
            <li key={rule} className="flex gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
              {rule}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        Your code: <span className="font-mono font-semibold text-foreground">{code || "Not created yet"}</span>
        {" · "}
        {points >= 1
          ? "Enough for a free term."
          : "Three sessions make one point. A session is three months of real use."}
      </p>
    </section>
  );
}

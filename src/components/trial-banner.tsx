import { Link } from "@tanstack/react-router";
import { AlertTriangle, Clock } from "lucide-react";

import type { Me } from "@/hooks/use-me";
import { billingState, PLANS, planOf } from "@/lib/billing";
import { Button } from "@/components/ui/button";

/** Trial / unpaid notice for school administrators. */
export function TrialBanner({ org }: { org: NonNullable<Me["org"]> }) {
  const state = billingState(org);
  if (state.status === "active") return null;

  if (state.status === "expired") {
    const chosen = planOf(org.plan);
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive p-4 text-destructive-foreground"
      >
        <AlertTriangle className="size-5 shrink-0" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">Pay to start {PLANS[chosen].label}.</span>{" "}
          <span className="opacity-90">
            Parent emails, alerts, downloads, buses and extra schools are paused until you pay.
            Scanning still works.
          </span>
        </p>
        <Button asChild size="sm" variant="secondary">
          <Link to="/settings" hash="billing">
            Choose a plan
          </Link>
        </Button>
      </div>
    );
  }

  const day = (iso: string) =>
    new Date(iso).toLocaleDateString("en-NG", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  const paidPastFreeMonth = org.paid_until && new Date(org.paid_until) > new Date(org.trial_ends_at);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
      <Clock className="size-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">
          Pro free month: {state.daysLeft} {state.daysLeft === 1 ? "day" : "days"} left.
        </span>{" "}
        <span className="text-muted-foreground">
          Your free month ends on {day(org.trial_ends_at)}.{" "}
          {paidPastFreeMonth
            ? `Then your paid month runs until ${day(org.paid_until!)}. Nothing to pay now.`
            : "After that, paying continues Pro and keeps buses and parent alerts running."}
        </span>
      </p>
      <Button asChild size="sm" variant="outline">
        <Link to="/settings" hash="billing">
          View plans
        </Link>
      </Button>
    </div>
  );
}

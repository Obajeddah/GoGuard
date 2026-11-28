import { Link } from "@tanstack/react-router";
import { AlertTriangle, Clock } from "lucide-react";

import type { Me } from "@/hooks/use-me";
import { billingState, PLANS, planOf, TRIAL_DAYS } from "@/lib/billing";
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
            Parent emails, alerts, downloads, buses and extra campuses are paused until you pay.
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

  const soon = state.daysLeft <= 7;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
      <Clock className="size-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">
          Pro free trial: {state.daysLeft} {state.daysLeft === 1 ? "day" : "days"} left.
        </span>{" "}
        <span className="text-muted-foreground">
          {soon ? "Nothing is charged automatically. " : ""}
          Your {TRIAL_DAYS}-day trial ends on{" "}
          {new Date(org.trial_ends_at).toLocaleDateString("en-NG", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
          . After that, paying continues Pro and keeps buses and parent alerts running.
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

import type { ReactNode } from "react";
import { Check } from "lucide-react";

import {
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  PLAN_IDS,
  PLANS,
  quote,
  TRIAL_MONTHS,
  type PlanId,
} from "@/lib/billing";
import { cn } from "@/lib/utils";

const PLAN_COPY: Record<PlanId, { note: string; limits: string; features: string[] }> = {
  basic: {
    note: "School administration and pupil management, without transport.",
    limits: "1 school · no school buses · 1–1,000 pupils priced in bands",
    features: [
      "Pupil management",
      "Parent App for every family",
      "Attendance management",
      "QR entry and exit scanning",
      "Parent notifications",
      "Basic reports",
      "Priced by active pupil count",
    ],
  },
  standard: {
    note: "One school that runs school buses.",
    limits: `1 school · ${PLANS.standard.mainBuses} school buses included`,
    features: [
      "Everything in Basic",
      "School bus management",
      "Bus-to-pupil assignment",
      "Live bus map while a journey runs, not an all-day GPS feed",
      "Bus-on-the-way alerts",
      "Boarding and drop-off confirmation",
      "Unfinished-journey alerts",
      "Transport reports and activity records",
      `${formatNaira(EXTRA_BUS_NAIRA)}/month for each extra bus`,
    ],
  },
  pro: {
    note: "Two branches or more, run together or separately.",
    limits: "2 branches or more · buses as you add them",
    features: [
      "Everything in Standard",
      "Centralised multi-branch dashboard",
      "Independent branch management",
      "Separate branch administrators",
      "Consolidated reports across branches",
      "Branch-specific pupils and buses",
      "Centralised billing",
      `${formatNaira(EXTRA_CAMPUS_NAIRA)}/month for each extra branch`,
      `${formatNaira(EXTRA_BUS_NAIRA)}/month for each extra bus`,
    ],
  },
};

/**
 * The three plan cards; `action` renders each card's button. Only Pro carries
 * the free month, which starts after its first payment.
 */
export function PlanCards({
  action,
  highlight = "pro",
  current,
}: {
  action: (plan: PlanId) => ReactNode;
  highlight?: PlanId;
  current?: PlanId | null;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {PLAN_IDS.map((id) => {
        const plan = PLANS[id];
        const copy = PLAN_COPY[id];
        const featured = id === highlight;
        // The smallest bill a school on this plan can have: Pro starts at two
        // schools, so its card shows the price for two.
        const entry = quote(id);
        return (
          <div
            key={id}
            className={cn(
              "relative flex flex-col rounded-3xl p-6",
              featured ? "bg-gradient-ink text-ink-foreground shadow-pass" : "border bg-card",
            )}
          >
            {current === id ? (
              <span className="absolute right-5 top-5 rounded-full bg-checkin px-2.5 py-0.5 text-xs font-semibold text-checkin-foreground">
                Your plan
              </span>
            ) : (
              plan.trial && (
                <span className="absolute right-5 top-5 rounded-full bg-signal px-2.5 py-0.5 text-xs font-semibold text-signal-foreground">
                  First month free
                </span>
              )
            )}
            <p className="font-display text-xl font-semibold">{plan.label}</p>
            <p
              className={cn("mt-1 text-sm", featured ? "text-ink-muted" : "text-muted-foreground")}
            >
              {copy.note}
            </p>
            <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-4xl font-extrabold">
                {formatNaira(entry.totalNaira)}
              </span>
              <span
                className={cn("text-sm", featured ? "text-ink-muted" : "text-muted-foreground")}
              >
                {id === "pro" ? "per month for 2 schools" : "per month for 1–100 pupils"}
              </span>
            </p>
            {id === "pro" && (
              <p
                className={cn(
                  "mt-1 text-xs",
                  featured ? "text-ink-muted" : "text-muted-foreground",
                )}
              >
                {formatNaira(entry.baseNaira)} main school + {formatNaira(entry.campusNaira)} second
                school
              </p>
            )}
            <p
              className={cn("mt-1 text-sm font-medium", featured ? "text-signal" : "text-primary")}
            >
              {copy.limits}
            </p>
            {!plan.trial && (
              <p
                className={cn(
                  "mt-1 text-xs",
                  featured ? "text-ink-muted" : "text-muted-foreground",
                )}
              >
                No free month
              </p>
            )}
            {plan.trial && (
              <p
                className={cn(
                  "mt-1 text-xs",
                  featured ? "text-ink-muted" : "text-muted-foreground",
                )}
              >
                {TRIAL_MONTHS === 1 ? "One month" : `${TRIAL_MONTHS} months`} free after your first
                payment
              </p>
            )}
            <ul className="mt-5 flex-1 space-y-2 text-sm">
              {copy.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      featured ? "text-signal" : "text-checkin",
                    )}
                  />
                  {f}
                </li>
              ))}
            </ul>
            <div className="mt-6">{action(id)}</div>
          </div>
        );
      })}
    </div>
  );
}

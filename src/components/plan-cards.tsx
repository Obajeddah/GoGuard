import type { ReactNode } from "react";
import { Check } from "lucide-react";

import {
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  PLAN_IDS,
  PLANS,
  quote,
  TRIAL_DAYS,
  type PlanId,
} from "@/lib/billing";
import { cn } from "@/lib/utils";

const PLAN_COPY: Record<PlanId, { note: string; limits: string; features: string[] }> = {
  basic: {
    note: "School administration and pupil management, without transport.",
    limits: "1 campus · no school buses",
    features: [
      "Pupil management",
      "Parent App for every family",
      "Attendance management",
      "QR entry and exit scanning",
      "Parent notifications",
      "Basic reports",
    ],
  },
  standard: {
    note: "One campus that runs school buses.",
    limits: "1 campus · 3 school buses",
    features: [
      "Everything in Basic",
      "School bus management",
      "Bus-to-pupil assignment",
      "Parent bus notifications",
      "Transport monitoring",
      "Bus activity records",
      `${formatNaira(EXTRA_BUS_NAIRA)}/month for each extra bus`,
    ],
  },
  pro: {
    note: "Two or three campuses, run together or separately.",
    limits: "2 to 3 campuses · 5 to 7 school buses",
    features: [
      "Everything in Standard",
      "Centralised multi-campus dashboard",
      "Independent campus management",
      "Separate campus administrators",
      "Consolidated reports across campuses",
      "Campus-specific pupils and buses",
      "Centralised billing",
      `${formatNaira(EXTRA_CAMPUS_NAIRA)}/month for each extra campus`,
      `${formatNaira(EXTRA_BUS_NAIRA)}/month for each extra bus`,
    ],
  },
};

/**
 * The three plan cards; `action` renders each card's button. Only Pro carries
 * the free trial badge, which is what the signup form and database enforce too.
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
        // campuses, so its card shows the price for two.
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
                  {TRIAL_DAYS}-day free trial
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
                {id === "pro" ? "per month for 2 campuses" : "per month"}
              </span>
            </p>
            {id === "pro" && (
              <p
                className={cn("mt-1 text-xs", featured ? "text-ink-muted" : "text-muted-foreground")}
              >
                {formatNaira(entry.baseNaira)} main campus + {formatNaira(entry.campusNaira)} second
                campus
              </p>
            )}
            <p
              className={cn("mt-1 text-sm font-medium", featured ? "text-signal" : "text-primary")}
            >
              {copy.limits}
            </p>
            {!plan.trial && (
              <p
                className={cn("mt-1 text-xs", featured ? "text-ink-muted" : "text-muted-foreground")}
              >
                No free trial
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

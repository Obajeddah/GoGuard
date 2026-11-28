import { Check, Minus } from "lucide-react";
import {
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  MAX_CAMPUSES,
  PLAN_IDS,
  PLANS,
  quote,
  TRIAL_DAYS,
  CAMPUS_BUSES,
  MAIN_BUSES,
} from "@/lib/billing";

type Value = string | boolean;

const price = (plan: (typeof PLAN_IDS)[number]) => formatNaira(quote(plan).totalNaira);

/** Buses a full Pro subscription covers: main campus plus each extra campus. */
const PRO_BUSES = MAIN_BUSES + CAMPUS_BUSES * (MAX_CAMPUSES - 1);
/** Pro starts at two campuses, and so does its smallest bill. */
const PRO_FROM = quote("pro");

const ROWS: { group: string; rows: { label: string; values: [Value, Value, Value] }[] }[] = [
  {
    group: "Plan size and price",
    rows: [
      {
        label: "Monthly price",
        values: [
          price("basic"),
          price("standard"),
          `${formatNaira(PRO_FROM.totalNaira)} for 2 campuses`,
        ],
      },
      {
        label: "Campuses",
        values: ["1", "1", `2 to ${MAX_CAMPUSES}`],
      },
      {
        label: "School buses included",
        values: [
          "0",
          `${PLANS.standard.mainBuses}`,
          `${PRO_FROM.includedBuses} at 2 campuses, ${PRO_BUSES} at ${MAX_CAMPUSES}`,
        ],
      },
      {
        label: "Additional campus",
        values: [
          "Not available",
          "Not available",
          `${formatNaira(EXTRA_CAMPUS_NAIRA)}/month each, from your second campus`,
        ],
      },
      {
        label: "Additional bus",
        values: [
          "Not available",
          `${formatNaira(EXTRA_BUS_NAIRA)}/month each`,
          `${formatNaira(EXTRA_BUS_NAIRA)}/month each`,
        ],
      },
      { label: "Free trial", values: [false, false, `${TRIAL_DAYS} days`] },
    ],
  },
  {
    group: "School administration",
    rows: [
      { label: "Pupil management", values: [true, true, true] },
      { label: "Parent App for every family", values: [true, true, true] },
      { label: "Attendance management", values: [true, true, true] },
      { label: "QR entry and exit scanning", values: [true, true, true] },
      { label: "Guardian photo verification at the gate", values: [true, true, true] },
      { label: "Parent notifications", values: [true, true, true] },
      { label: "Basic reports", values: [true, true, true] },
      { label: "Up to 4 guardians per pupil", values: [true, true, true] },
      { label: "CSV and Excel downloads", values: [true, true, true] },
    ],
  },
  {
    group: "School transport",
    rows: [
      { label: "School bus management", values: [false, true, true] },
      { label: "Bus-to-pupil assignment", values: [false, true, true] },
      { label: "Parent bus notifications", values: [false, true, true] },
      { label: "Transport monitoring and fleet map", values: [false, true, true] },
      { label: "Bus activity records", values: [false, true, true] },
      { label: "Bus app with offline queue", values: [false, true, true] },
    ],
  },
  {
    group: "Multiple campuses",
    rows: [
      { label: "Centralised multi-campus dashboard", values: [false, false, true] },
      { label: "Independent campus management", values: [false, false, true] },
      { label: "Separate campus administrators", values: [false, false, true] },
      { label: "Consolidated reports across campuses", values: [false, false, true] },
      { label: "Campus-specific pupil and bus management", values: [false, false, true] },
      { label: "Centralised subscription and billing", values: [false, false, true] },
    ],
  },
];

export function PlanComparison() {
  return (
    <section className="mt-16 border-t border-border pt-12" aria-labelledby="comparison-title">
      <p className="text-xs font-semibold uppercase tracking-widest text-primary">
        Full comparison
      </p>
      <h2 id="comparison-title" className="mt-3 text-3xl font-bold">
        What’s included in each plan.
      </h2>
      <div
        className="mt-8 max-w-full overflow-x-auto"
        role="region"
        aria-label="Scrollable plan comparison"
      >
        <table className="w-full min-w-[650px] border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-border">
              <th
                scope="col"
                className="w-2/5 py-5 pr-4 text-left font-medium text-muted-foreground"
              >
                Features
              </th>
              {PLAN_IDS.map((id) => (
                <th
                  scope="col"
                  key={id}
                  className="px-3 py-5 text-center font-display text-base text-primary"
                >
                  {PLANS[id].label}
                </th>
              ))}
            </tr>
          </thead>
          {ROWS.map((group) => (
            <tbody key={group.group}>
              <tr>
                <th
                  colSpan={4}
                  scope="colgroup"
                  className="bg-secondary/50 px-3 py-3 text-left font-semibold"
                >
                  {group.group}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label} className="border-b border-border">
                  <th scope="row" className="py-4 pr-4 text-left font-normal">
                    {row.label}
                  </th>
                  {row.values.map((value, i) => (
                    <td key={i} className="px-3 py-4 text-center">
                      {typeof value === "boolean" ? (
                        value ? (
                          <>
                            <Check className="mx-auto size-5 text-checkin" aria-hidden />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="mx-auto size-4 text-muted-foreground" aria-hidden />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        value
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

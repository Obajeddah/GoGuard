import { Check, Minus } from "lucide-react";
import {
  EXTRA_BRANCH_NAIRA,
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  PLAN_IDS,
  PLANS,
  quote,
} from "@/lib/billing";

type Value = string | boolean;

const price = (plan: (typeof PLAN_IDS)[number]) => formatNaira(quote(plan).totalNaira);

/** Pro starts at two schools, and so does its smallest bill. */
const PRO_FROM = quote("pro");
/** The same two schools bought without buses, 8,500 then 7,500. */
const PRO_NO_BUS_FROM = quote("pro", { campuses: 2, noBuses: true });

const ROWS: { group: string; rows: { label: string; values: [Value, Value, Value] }[] }[] = [
  {
    group: "Plan size and price",
    rows: [
      {
        label: "Monthly price",
        values: [
          `${price("basic")} from`,
          `${price("standard")} from`,
          `${formatNaira(PRO_FROM.totalNaira)} from, for 2 schools with 5 buses, or ${formatNaira(
            PRO_NO_BUS_FROM.totalNaira,
          )} without buses`,
        ],
      },
      {
        label: "Pupils",
        values: [
          "100 minimum, then ₦80 a pupil, falling to ₦60 at 1,000",
          "100 minimum, then ₦80 a pupil, falling to ₦60 at 1,000",
          "Each school priced on its own pupils",
        ],
      },
      {
        label: "Schools",
        values: ["1", "1", "2 or more"],
      },
      {
        label: "School buses",
        values: [
          "Not included",
          `${PLANS.standard.mainBuses} included`,
          `${PLANS.pro.mainBuses + PLANS.pro.campusBuses} come with 2 schools, 2 more are paid inside the base, then ${formatNaira(
            EXTRA_BUS_NAIRA,
          )}/month each. None on Pro No-Bus`,
        ],
      },
      {
        label: "Pro without buses (Pro No-Bus)",
        values: [
          "Not available",
          "Not available",
          `${formatNaira(PRO_NO_BUS_FROM.totalNaira)}/month for 2 schools, ${formatNaira(
            PLANS.pro.amountNaira,
          )} for the main school and ${formatNaira(
            EXTRA_CAMPUS_NAIRA,
          )} for the second, no fleet tools`,
        ],
      },
      {
        label: "Additional school",
        values: [
          "Not available",
          "Not available",
          `${formatNaira(EXTRA_CAMPUS_NAIRA)}/month for the second, then ${formatNaira(
            EXTRA_BRANCH_NAIRA,
          )}/month each with 3 buses`,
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
      {
        label: "Free month",
        values: [
          "One month free when you register",
          "One month free when you register",
          "One month free when you register",
        ],
      },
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
      {
        label: "Live bus map (while a journey runs, not an all-day GPS feed)",
        values: [false, true, true],
      },
      { label: "Bus-on-the-way alerts", values: [false, true, true] },
      { label: "Boarding confirmation", values: [false, true, true] },
      { label: "Onboard visibility", values: [false, true, true] },
      { label: "Drop-off confirmation", values: [false, true, true] },
      { label: "Unfinished-journey alerts", values: [false, true, true] },
      { label: "Transport reports and bus activity records", values: [false, true, true] },
      { label: "Bus app with offline queue", values: [false, true, true] },
    ],
  },
  {
    group: "Multiple branches",
    rows: [
      { label: "Centralised multi-school dashboard", values: [false, false, true] },
      { label: "Independent school management", values: [false, false, true] },
      { label: "Separate school administrators", values: [false, false, true] },
      { label: "Consolidated reports across schools", values: [false, false, true] },
      { label: "School-specific pupil and bus management", values: [false, false, true] },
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

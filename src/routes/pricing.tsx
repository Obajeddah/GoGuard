import { createFileRoute, Link } from "@tanstack/react-router";

import { Brand } from "@/components/brand";
import { PlanCards } from "@/components/plan-cards";
import { PlanComparison } from "@/components/plan-comparison";
import { Button } from "@/components/ui/button";
import {
  EXTRA_BUS_NAIRA,
  EXTRA_CAMPUS_NAIRA,
  formatNaira,
  PLANS,
  quote,
  TRIAL_DAYS,
  type PlanId,
} from "@/lib/billing";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing · GoGuard" },
      {
        name: "description",
        content: `GoGuard for schools: Basic ${formatNaira(PLANS.basic.amountNaira)}/month, Standard ${formatNaira(PLANS.standard.amountNaira)}/month with 3 buses, Pro ${formatNaira(quote("pro").totalNaira)}/month for 2 or 3 campuses with a ${TRIAL_DAYS}-day free trial.`,
      },
      { property: "og:title", content: "Pricing · GoGuard" },
      {
        property: "og:description",
        content: `From ${formatNaira(PLANS.basic.amountNaira)} a month. Pro starts with a ${TRIAL_DAYS}-day free trial.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Pricing,
});

/** The worked examples a school can check its own bill against. */
const EXAMPLES: { plan: PlanId; campuses: number; buses: number; note: string }[] = [
  { plan: "basic", campuses: 1, buses: 0, note: "One campus, no buses" },
  { plan: "standard", campuses: 1, buses: 3, note: "One campus, buses within the allowance" },
  { plan: "standard", campuses: 1, buses: 4, note: "One campus, one extra bus" },
  { plan: "pro", campuses: 2, buses: 3, note: "Two campuses, buses within the allowance" },
  { plan: "pro", campuses: 2, buses: 5, note: "Two campuses, all buses included" },
  { plan: "pro", campuses: 3, buses: 7, note: "Three campuses, all buses included" },
  { plan: "pro", campuses: 3, buses: 8, note: "Three campuses, one extra bus" },
];

function Pricing() {
  const action = (id: PlanId) => (
    <Button
      asChild
      variant={id === "pro" ? "signal" : "default"}
      size="lg"
      className="w-full"
    >
      <Link to="/signup" search={{ plan: id }}>
        {PLANS[id].trial ? `Start ${TRIAL_DAYS}-day free trial` : "Get started"}
      </Link>
    </Button>
  );

  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Brand />
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link to="/auth">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/signup">Register</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 md:pt-14">
        <h1 className="text-4xl font-extrabold md:text-5xl">Pricing</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          Pro comes with a {TRIAL_DAYS}-day free trial. Basic and Standard start when you pay.
        </p>
        <p className="mt-3 max-w-3xl text-muted-foreground">
          One campus with school buses is Standard. Pro is for schools running two or three campuses,
          so it always includes your main campus and the first extra one. A school that opens a second
          campus later can move up to Pro from Settings.
        </p>
        <div className="mt-8">
          <PlanCards action={action} />
        </div>

        <section className="mt-14" aria-labelledby="addons-title">
          <h2 id="addons-title" className="text-2xl font-bold">
            Campuses and buses, priced the same everywhere.
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border bg-card p-5">
              <p className="font-display text-lg font-semibold">
                {formatNaira(EXTRA_BUS_NAIRA)} per month for each extra bus
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Standard includes {PLANS.standard.mainBuses} buses and Pro includes{" "}
                {PLANS.standard.mainBuses} on the main campus plus 2 for every extra campus. Any
                bus beyond that is {formatNaira(EXTRA_BUS_NAIRA)} a month, on any plan.
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-5">
              <p className="font-display text-lg font-semibold">
                {formatNaira(EXTRA_CAMPUS_NAIRA)} per month for each extra campus
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Pro covers a main campus and up to two more, and every extra campus brings 2 buses
                with it. Pro is billed from two campuses up, so a Pro bill starts at{" "}
                {formatNaira(quote("pro").totalNaira)} a month for 2 campuses and 5 buses.
              </p>
            </div>
          </div>
        </section>

        <section className="mt-12" aria-labelledby="examples-title">
          <h2 id="examples-title" className="text-2xl font-bold">
            What a bill looks like.
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your own bill is calculated from your campuses and buses, and shown in Settings before
            you pay.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-border text-left">
                  <th scope="col" className="py-3 pr-4 font-medium text-muted-foreground">
                    Subscription
                  </th>
                  <th scope="col" className="py-3 pr-4 font-medium text-muted-foreground">
                    Campuses and buses
                  </th>
                  <th scope="col" className="py-3 text-right font-medium text-muted-foreground">
                    Monthly
                  </th>
                </tr>
              </thead>
              <tbody>
                {EXAMPLES.map((example) => (
                  <tr key={`${example.plan}-${example.campuses}-${example.buses}`} className="border-b border-border">
                    <th scope="row" className="py-3 pr-4 text-left font-medium">
                      {PLANS[example.plan].label}
                    </th>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {example.campuses} {example.campuses === 1 ? "campus" : "campuses"},{" "}
                      {example.buses === 0 ? "no buses" : `${example.buses} buses`}
                      {" · "}
                      {example.note}
                    </td>
                    <td className="py-3 text-right font-semibold">
                      {formatNaira(
                        quote(example.plan, {
                          campuses: example.campuses,
                          buses: example.buses,
                        }).totalNaira,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <p className="mt-8 text-sm text-muted-foreground">
          Billed monthly. Pay by card, bank transfer or USSD.
        </p>
        <PlanComparison />
      </main>
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";

import { Brand } from "@/components/brand";
import { PlanCards } from "@/components/plan-cards";
import { PlanComparison } from "@/components/plan-comparison";
import { Button } from "@/components/ui/button";
import { EXTRA_BUS_NAIRA, EXTRA_CAMPUS_NAIRA, formatNaira, PLANS, quote } from "@/lib/billing";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing · GoGuard" },
      {
        name: "description",
        content: `GoGuard for schools: Basic ${formatNaira(PLANS.basic.amountNaira)}/month, Standard ${formatNaira(PLANS.standard.amountNaira)}/month with 3 buses, Pro ${formatNaira(quote("pro").totalNaira)}/month for 2 branches, with the first month free after payment.`,
      },
      { property: "og:title", content: "Pricing · GoGuard" },
      {
        property: "og:description",
        content: `From ${formatNaira(PLANS.basic.amountNaira)} a month. Pro gives you ${formatNaira(EXTRA_CAMPUS_NAIRA)} for each branch you add and ${formatNaira(EXTRA_BUS_NAIRA)} for each extra bus.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Pricing,
});

function Pricing() {
  const action = (id: "basic" | "standard" | "pro") => (
    <Button asChild variant={id === "pro" ? "signal" : "default"} size="lg" className="w-full">
      <Link to="/signup" search={{ plan: id }}>
        Get started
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
        <div className="mt-8">
          <PlanCards action={action} />
        </div>
        <PlanComparison />
      </main>
    </div>
  );
}

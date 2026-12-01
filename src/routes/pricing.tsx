import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3,
  Bell,
  BellRing,
  Bus,
  Building2,
  Check,
  CircleDollarSign,
  FileText,
  MapPin,
  QrCode,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Brand } from "@/components/brand";
import { PricingCalculator } from "@/components/pricing-calculator";
import { Button } from "@/components/ui/button";
import { accessOf, useMe } from "@/hooks/use-me";
import { homeFor } from "@/lib/access";
import { formatNaira } from "@/lib/billing";
import { getPublishedPricing } from "@/lib/finance.functions";
import {
  DEFAULT_PRICING,
  entryPriceNaira,
  freePupilSlotsFor,
  pupilBandSentence,
  pupilPriceNaira,
  type PricingConfig,
  type PricingPlanId,
} from "@/lib/pricing-engine";

const ENTRY_AMOUNTS: Record<PricingPlanId, number> = DEFAULT_PRICING.tiers[0]?.amounts ?? {
  basic: 8_500,
  standard: 13_500,
  pro: 8_500,
};

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "GoGuard · School Management & Child Safety Platform" },
      {
        name: "description",
        content: `GoGuard pricing for Nigerian private schools: Basic from ${formatNaira(
          ENTRY_AMOUNTS.basic,
        )} a month, Standard from ${formatNaira(
          ENTRY_AMOUNTS.standard,
        )} with three buses, and Pro for proprietors who run more than one school.`,
      },
      { property: "og:title", content: "GoGuard · School Management & Child Safety Platform" },
      {
        property: "og:description",
        content:
          "School management, attendance, gate safety and safer school transport in one platform. See exactly what your school would pay.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Pricing,
});

const BASIC_POINTS = [
  {
    icon: Users,
    title: "Pupil management",
    line: "Organise pupil records and enrolment information in one place, with each child's class and guardians attached.",
  },
  {
    icon: Users,
    title: "Parent App",
    line: "Parents get their own child's school information through an installable web app, with no app store download.",
  },
  {
    icon: FileText,
    title: "Attendance",
    line: "Attendance is recorded digitally and fills itself in from gate scans, ready for reports.",
  },
  {
    icon: QrCode,
    title: "QR entry and exit",
    line: "Every guardian has a personal QR pass with their photo, so the gate knows exactly who may collect a child.",
  },
  {
    icon: Bell,
    title: "Parent notifications",
    line: "Keep parents informed about the school activities that concern their child.",
  },
  {
    icon: BarChart3,
    title: "Basic reports",
    line: "Administrators get the essential school reports and can download them for record keeping.",
  },
];

const STANDARD_POINTS = [
  {
    icon: MapPin,
    title: "Live bus map",
    line: "Parents see the bus move while a journey runs, from boarding to drop-off. It is not an all-day GPS feed of their child, and only the school holds the full tracking view.",
  },
  {
    icon: BellRing,
    title: "Bus-on-the-way alerts",
    line: "Parents are told when the bus is approaching or has started its journey, so nobody is caught unprepared.",
  },
  {
    icon: ShieldCheck,
    title: "Boarding confirmation",
    line: "A parent is told the moment their child is recorded as boarding the assigned bus.",
  },
  {
    icon: Bus,
    title: "Onboard visibility",
    line: "Parents can see whether their child is still recorded as onboard, without calling the school.",
  },
  {
    icon: Check,
    title: "Drop-off confirmation",
    line: "A parent is told when their child is recorded as dropped off at the end of the trip.",
  },
  {
    icon: BellRing,
    title: "Unfinished-journey alerts",
    line: "If a journey ends while a child is still recorded as onboard, the system flags it and alerts the right people.",
  },
  {
    icon: BarChart3,
    title: "Bus activity records",
    line: "Administrators can review each journey, its timing and what happened on it.",
  },
  {
    icon: Users,
    title: "Bus-to-pupil assignment",
    line: "Each pupil is assigned to the correct bus, so notifications reach the right family every time.",
  },
];

function Pricing() {
  // A school that is already signed in gets its dashboard here instead of an
  // invite to sign in or register again.
  const { data: me } = useMe();
  const fetchPricing = useServerFn(getPublishedPricing);
  const { data } = useQuery({
    queryKey: ["published-pricing"],
    queryFn: () => fetchPricing(),
    initialData: { config: DEFAULT_PRICING, currency: "NGN" },
    staleTime: 5 * 60_000,
  });
  const config: PricingConfig = data?.config ?? DEFAULT_PRICING;

  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4">
        <div>
          <Brand />
          <p className="mt-1 hidden text-xs font-medium uppercase tracking-widest text-muted-foreground sm:block">
            School Management &amp; Child Safety Platform
          </p>
        </div>
        <div className="flex items-center gap-2">
          {me ? (
            <Button asChild size="sm">
              <a href={homeFor(accessOf(me))}>Open dashboard</a>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/auth">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/signup">Register</Link>
              </Button>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        {/* A. Hero */}
        <section className="pt-6 md:pt-12">
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg" variant="outline">
              <Link to="/compare-plans">Compare plans</Link>
            </Button>
            <p className="text-sm text-muted-foreground">
              From {formatNaira(config.tiers[0]?.amounts.basic ?? 0)} a month. No hidden fees.
            </p>
          </div>
        </section>

        {/* B. Calculator */}
        <div className="mt-12">
          <PricingCalculator config={config} />
        </div>

        {/* C. Basic */}
        <section className="mt-20" aria-labelledby="basic-title">
          <div className="rounded-3xl border bg-card p-6 sm:p-9">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Basic plan
            </p>
            <h2 id="basic-title" className="mt-3 font-display text-3xl font-bold">
              Digital administration, without transport management.
            </h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Basic is for a school that wants pupil records, attendance, gate safety and a parent
              app in place, and does not run school buses. It gives your office a calm, reliable
              record of every child without paying for transport tools you do not use.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {BASIC_POINTS.map((point) => (
                <div key={point.title} className="rounded-2xl border bg-background p-4">
                  <p className="flex items-center gap-2 font-semibold">
                    <point.icon className="size-4 shrink-0 text-primary" aria-hidden /> {point.title}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{point.line}</p>
                </div>
              ))}
            </div>
          </div>
          <PriceBands
            config={config}
            plan="basic"
            note="One school, no school buses. Buses and extra schools are added separately."
          />
        </section>

        {/* D. Standard */}
        <section className="mt-6" aria-labelledby="standard-title">
          <div className="rounded-3xl border bg-card p-6 sm:p-9">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Standard plan
            </p>
            <h2 id="standard-title" className="mt-3 font-display text-3xl font-bold">
              School management and transport safety, together.
            </h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Standard includes everything in Basic, then adds the part parents talk about most:
              knowing their child boarded safely, is still on the bus, and has arrived. Three buses
              are included. Each extra active bus is {formatNaira(config.extraBusNaira)} a month.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {STANDARD_POINTS.map((point) => (
                <div key={point.title} className="rounded-2xl border bg-background p-4">
                  <p className="flex items-center gap-2 font-semibold">
                    <point.icon className="size-4 shrink-0 text-primary" aria-hidden /> {point.title}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{point.line}</p>
                </div>
              ))}
            </div>
          </div>
          <PriceBands
            config={config}
            plan="standard"
            note={`One school, ${config.includedBuses.standard} buses included. Each extra active bus is ${formatNaira(
              config.extraBusNaira,
            )} a month.`}
          />
        </section>

        {/* E. Pro */}
        <section className="mt-6" aria-labelledby="pro-title">
          <div className="rounded-3xl bg-gradient-ink p-6 text-ink-foreground sm:p-9">
            <p className="text-xs font-semibold uppercase tracking-widest text-signal">
              Pro multi-school plan
            </p>
            <h2 id="pro-title" className="mt-3 font-display text-3xl font-bold">
              One proprietor, several schools, one clear bill.
            </h2>
            <p className="mt-3 max-w-2xl text-ink-muted">
              Pro is for proprietors, school groups and organisations running more than one
              independent school. Each school keeps its own pupils, parents, attendance, buses and
              administrators. You see the whole group from one dashboard and pay on one bill.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {[
                ["Centralised multi-school dashboard", "See every school from one place."],
                ["Independent school management", "Each school runs its own day to day."],
                ["Separate school administrators", "Staff only see the school they work in."],
                ["School-specific pupils and buses", "No mixed records, no cross-school access."],
                ["Consolidated reports", "Compare performance across the group."],
                ["Centralised billing", "One subscription, one payment."],
              ].map(([title, line]) => (
                <div key={title} className="rounded-2xl border border-ink-foreground/15 p-4">
                  <p className="flex items-center gap-2 font-semibold">
                    <Check className="size-4 shrink-0 text-signal" aria-hidden /> {title}
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">{line}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 rounded-2xl bg-ink-foreground/10 p-4 text-sm">
              <p className="font-semibold">How the Pro price works</p>
              <ul className="mt-2 space-y-1 text-ink-muted">
                <li>
                  Main school: {formatNaira(pupilPriceNaira(config, "pro", 100))} a month for its
                  first 100 pupils, with three buses.
                </li>
                <li>
                  Second school: {formatNaira(config.extraSchoolNaira)} a month for its first 100
                  pupils, with {config.extraSchoolBuses} buses.
                </li>
                <li>
                  A third school or more: {formatNaira(config.extraBranchNaira)} a month for its
                  first 100 pupils, with {config.extraBranchBuses} buses, one of them paid for.
                </li>
                <li>Above a school's first 100 pupils: {pupilBandSentence(config)}.</li>
                <li>
                  Bigger schools get free pupil slots: 10 above 200 pupils, 15 above 500 and 20
                  above 750, so those pupils cost nothing.
                </li>
                <li>
                  Two schools of 100 pupils each with seven buses start at{" "}
                  {formatNaira(config.minimumMonthlyNaira.pro ?? 0)} a month: five buses come with
                  the two schools and two are paid for.
                </li>
                <li>
                  No buses? Pro No-Bus is {formatNaira(entryPriceNaira(config, "pro"))} for each
                  school's first 100 pupils, so two schools are{" "}
                  {formatNaira(entryPriceNaira(config, "pro") * 2)} a month, with no fleet tools and
                  no bus charge.
                </li>
                <li>
                  Each bus above the included ones: {formatNaira(config.extraBusNaira)} a month.
                </li>
              </ul>
            </div>
          </div>
          <PriceBands
            config={config}
            plan="pro"
            note="Main school pupil price, before extra schools and buses."
            heading="Pro pupil price (main school)"
          />
        </section>

        {/* G. Transparent billing */}
        <section
          className="mt-20 rounded-3xl border bg-card p-6 sm:p-9"
          aria-labelledby="billing-title"
        >
          <div className="flex items-center gap-2">
            <CircleDollarSign className="size-5 text-primary" aria-hidden />
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Transparent billing
            </p>
          </div>
          <h2 id="billing-title" className="mt-3 font-display text-3xl font-bold">
            Know exactly what you're paying for.
          </h2>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {[
              "Subscription is based on your active enrolled pupil capacity, not logins or parent accounts.",
              `Standard includes ${config.includedBuses.standard} buses. Each additional active bus has a separate monthly charge.`,
              `A second school on Pro is ${formatNaira(
                config.extraSchoolNaira,
              )} a month for its first 100 pupils with ${config.extraSchoolBuses} buses, and a third or further school is ${formatNaira(
                config.extraBranchNaira,
              )} with ${config.extraBranchBuses} buses.`,
              `Schools that run no buses buy Pro No-Bus at ${formatNaira(
                entryPriceNaira(config, "pro"),
              )} for each school's first 100 pupils, with no fleet tools and no bus charge.`,
              `Billing starts at 100 pupils per school, so a school with fewer pays the 100-pupil price.`,
              `Above 100 pupils every school pays by band: ${pupilBandSentence(
                config,
              )}. Each rate covers only the pupils inside its band, so the bill never falls when a school grows.`,
              "Bigger schools get free pupil slots: 10 above 200 pupils, 15 above 500 and 20 above 750.",
              "Monthly and termly payment options are available where enabled.",
              "Any applicable extra charge is shown in your price breakdown before checkout.",
              "A retired bus is not billed, and a withdrawn or graduated pupil is not counted.",
            ].map((line) => (
              <li key={line} className="flex gap-2 rounded-xl bg-secondary/60 p-3 text-sm">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted-foreground">
            GoGuard does not add hidden fees after checkout. If your school outgrows a band or needs
            something unusual, we agree the price with you first.
          </p>
        </section>

        <section className="mt-16 rounded-3xl bg-gradient-ink p-8 text-center text-ink-foreground">
          <Building2 className="mx-auto size-7 text-signal" aria-hidden />
          <h2 className="mt-3 font-display text-2xl font-bold">
            Bring your school onto one calm platform.
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-ink-muted">
            Register your school, set up your branch and invite your first parents. Our team can
            walk you through the pupil import.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!me && (
              <Button asChild variant="signal" size="lg">
                <Link to="/signup">Register your school</Link>
              </Button>
            )}
            <Button
              asChild
              variant="outline"
              size="lg"
              className="text-foreground hover:text-foreground"
            >
              <a href="#calculator">Calculate my price</a>
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

/** Sample sizes across the free-slot steps, used by the growth table. */
const GROWTH_PUPILS = [100, 250, 500, 750, 1_000];

function PriceBands({
  config,
  plan,
  note,
  heading = "What you pay as your school grows",
}: {
  config: PricingConfig;
  plan: "basic" | "standard" | "pro";
  note: string;
  heading?: string;
}) {
  return (
    <div className="mt-8 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{heading}</p>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">
                Active pupils
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Monthly price
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Free pupil slots
              </th>
            </tr>
          </thead>
          <tbody>
            {GROWTH_PUPILS.map((count) => {
              const slots = freePupilSlotsFor(config, count);
              return (
                <tr key={count} className="border-b last:border-0">
                  <td className="py-2.5 pr-4">{count.toLocaleString("en-NG")} pupils</td>
                  <td className="py-2.5 pr-4 font-semibold">
                    {formatNaira(pupilPriceNaira(config, plan, count))}
                  </td>
                  <td className="py-2.5 pr-4 text-muted-foreground">
                    {slots > 0 ? `${slots} free pupils` : "None yet"}
                  </td>
                </tr>
              );
            })}
            <tr>
              <td className="py-2.5 pr-4">Above 1,000 pupils</td>
              <td className="py-2.5 pr-4 text-muted-foreground" colSpan={2}>
                Tailored quote, agreed with you
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Billing starts at 100 pupils, so a smaller school pays the 100-pupil price. Above that,
        every pupil is charged by band: {pupilBandSentence(config)}. Each rate covers only the
        pupils inside its band, and extra buses and extra schools are added separately.
      </p>
    </div>
  );
}

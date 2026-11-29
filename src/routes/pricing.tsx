import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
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
import { PlanCards } from "@/components/plan-cards";
import { PlanComparison } from "@/components/plan-comparison";
import { PricingCalculator } from "@/components/pricing-calculator";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { formatNaira } from "@/lib/billing";
import { getPublishedPricing } from "@/lib/finance.functions";
import {
  DEFAULT_PRICING,
  planLabel,
  type PricingConfig,
  type PricingPlanId,
} from "@/lib/pricing-engine";

const ENTRY_AMOUNTS: Record<PricingPlanId, number> = DEFAULT_PRICING.tiers[0]?.amounts ?? {
  basic: 8_500,
  standard: 17_500,
  pro: 17_500,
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
    line: "Parents can follow their child's school bus on a live map while a journey is running.",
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

const FAQS = [
  {
    question: "Is GoGuard suitable for nursery and primary schools?",
    answer:
      "Yes. GoGuard is built for private schools of any size, from a nursery with a few dozen children to a group of secondary schools. You are priced on your active pupil count, so a small school starts on a small bill.",
  },
  {
    question: "Do parents need to download an application?",
    answer:
      "No app store download. Each family gets the GoGuard Parent App through a link from the school, and can add it to their phone's home screen from the browser. Each pupil can have up to four guardians, and each guardian has their own QR pass with their photo.",
  },
  {
    question: "Can parents see other children's information?",
    answer:
      "No. A parent sees only the children linked to their own account. Schools cannot see another school's records either, and driver accounts only see their assigned bus and journeys.",
  },
  {
    question: "How does live bus tracking work?",
    answer:
      "While a journey is running, the bus login on the school's phone sends the bus location, and parents of pupils on that bus see it on a live map. Tracking runs only during a journey, not all day.",
  },
  {
    question: "Does the driver need a dedicated GPS device?",
    answer:
      "No dedicated hardware is required. The bus uses the school's bus login on a phone with mobile data. Accuracy depends on the phone's location permission and network coverage.",
  },
  {
    question: "What happens when the phone loses internet connection?",
    answer:
      "The bus app keeps the ride records it is given and syncs them when the connection returns, so boarding and drop-off records are not lost. Live map position pauses until the connection is back.",
  },
  {
    question: "How does boarding confirmation work?",
    answer:
      "When a child is recorded as boarding the assigned bus, the guardians on that pupil's record receive a notification. Drop-off works the same way at the end of the journey.",
  },
  {
    question: "What happens if a child is still recorded onboard when a journey ends?",
    answer:
      "The journey is flagged as unfinished, the school is alerted, and the exception appears in the transport records. Safety notifications are never switched off because of a billing limit.",
  },
  {
    question: "Can a school add more buses?",
    answer: `Yes. Standard and Pro include ${DEFAULT_PRICING.includedBuses.standard} buses on the main school. Each extra active bus is ${formatNaira(
      DEFAULT_PRICING.extraBusNaira,
    )} a month. A bus you retire is not billed.`,
  },
  {
    question: "What happens when pupil enrolment increases?",
    answer:
      "Your price follows your active pupil band. At 80% of your purchased capacity we tell you, at 90% we warn you, and at 100% we ask you to upgrade. Existing journeys and safety alerts keep working throughout the grace period.",
  },
  {
    question: "Can a proprietor manage multiple schools?",
    answer: `Yes, on Pro. Your main school is priced like Standard and each additional school is ${formatNaira(
      DEFAULT_PRICING.extraSchoolNaira,
    )} a month. Every school keeps its own pupils, parents, buses, attendance and administrators, with one central bill.`,
  },
  {
    question: "Can subscriptions be paid termly?",
    answer:
      "Yes where termly billing is enabled. The calculator shows the termly amount for your school, and any termly discount is shown before you pay.",
  },
  {
    question: "What happens when a subscription expires?",
    answer:
      "Your records stay safe and the gate keeps scanning. Parent alerts, spreadsheet downloads, bus management and extra schools pause until the plan is paid. Nothing is deleted.",
  },
];

function Pricing() {
  const fetchPricing = useServerFn(getPublishedPricing);
  const { data } = useQuery({
    queryKey: ["published-pricing"],
    queryFn: () => fetchPricing(),
    initialData: { config: DEFAULT_PRICING, currency: "NGN" },
    staleTime: 5 * 60_000,
  });
  const config: PricingConfig = data?.config ?? DEFAULT_PRICING;

  const action = (id: "basic" | "standard" | "pro") => (
    <Button asChild variant={id === "pro" ? "signal" : "default"} size="lg" className="w-full">
      <Link to="/signup" search={{ plan: id }}>
        Choose {planLabel(id)}
      </Link>
    </Button>
  );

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
          <Button asChild variant="ghost" size="sm">
            <Link to="/auth">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/signup">Register</Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        {/* A. Hero */}
        <section className="pt-6 md:pt-12">
          <p className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            Clear pricing for Nigerian private schools
          </p>
          <h1 className="mt-4 max-w-3xl font-display text-4xl font-extrabold leading-tight md:text-5xl">
            Complete school management. Safer school transportation. Greater parental confidence.
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            GoGuard helps private schools manage pupils, monitor attendance, coordinate school
            transportation and keep parents informed throughout their child's school journey.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="signal">
              <a href="#calculator">
                Find Your School Plan <ArrowRight className="size-4" aria-hidden />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#compare">Compare plans</a>
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            From {formatNaira(config.tiers[0]?.amounts.basic ?? 0)} a month. No hidden fees.
          </p>
        </section>

        {/* B. Calculator */}
        <div className="mt-12">
          <PricingCalculator config={config} />
        </div>

        {/* C. Basic */}
        <section className="mt-20" aria-labelledby="basic-title">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Basic plan
            </p>
            <h2 id="basic-title" className="mt-3 font-display text-3xl font-bold">
              Digital administration, without transport management.
            </h2>
            <p className="mt-3 text-muted-foreground">
              Basic is for a school that wants pupil records, attendance, gate safety and a parent
              app in place, and does not run school buses. It gives your office a calm, reliable
              record of every child without paying for transport tools you do not use.
            </p>
          </div>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {BASIC_POINTS.map((point) => (
              <div key={point.title} className="rounded-2xl border bg-card p-5">
                <point.icon className="size-5 text-primary" aria-hidden />
                <p className="mt-3 font-semibold">{point.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{point.line}</p>
              </div>
            ))}
          </div>
          <PriceBands config={config} plan="basic" note="One school, no school buses." />
        </section>

        {/* D. Standard */}
        <section className="mt-20" aria-labelledby="standard-title">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Standard plan
            </p>
            <h2 id="standard-title" className="mt-3 font-display text-3xl font-bold">
              School management and transport safety, together.
            </h2>
            <p className="mt-3 text-muted-foreground">
              Standard includes everything in Basic, then adds the part parents talk about most:
              knowing their child boarded safely, is still on the bus, and has arrived. Three buses
              are included. Each extra active bus is {formatNaira(config.extraBusNaira)} a month.
            </p>
          </div>
          <div className="mt-7 grid gap-4 sm:grid-cols-2">
            {STANDARD_POINTS.map((point) => (
              <div key={point.title} className="rounded-2xl border bg-card p-5">
                <point.icon className="size-5 text-primary" aria-hidden />
                <p className="mt-3 font-semibold">{point.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{point.line}</p>
              </div>
            ))}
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
        <section className="mt-20" aria-labelledby="pro-title">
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
                  Main school: the Standard price for its pupil band, from{" "}
                  {formatNaira(config.tiers[0]?.amounts.standard ?? 0)} a month.
                </li>
                <li>
                  Each additional school: {formatNaira(config.extraSchoolNaira)} a month, with{" "}
                  {config.extraSchoolBuses} buses included.
                </li>
                <li>Each bus above the allowance: {formatNaira(config.extraBusNaira)} a month.</li>
                <li>
                  Two schools on the smallest band start at{" "}
                  {formatNaira((config.tiers[0]?.amounts.pro ?? 0) + config.extraSchoolNaira)} a
                  month.
                </li>
              </ul>
            </div>
          </div>
          <PriceBands
            config={config}
            plan="pro"
            note="Priced per additional school, on the same pupil bands as the main school."
            heading="Pro pupil bands (main school)"
          />
        </section>

        {/* Choose */}
        <section id="choose" className="mt-20 scroll-mt-20">
          <h2 className="font-display text-3xl font-bold">Choose your plan</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            You can move to a bigger plan whenever your school grows. Prices shown are the entry
            price for 1 to 100 pupils.
          </p>
          <div className="mt-7">
            <PlanCards action={action} highlight="standard" />
          </div>
        </section>

        {/* F. Comparison */}
        <div id="compare" className="scroll-mt-20">
          <PlanComparison />
        </div>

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
              `Multi-school operators pay the main school price plus ${formatNaira(
                config.extraSchoolNaira,
              )} for each additional school.`,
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

        {/* H. FAQ */}
        <section className="mt-20" aria-labelledby="faq-title">
          <h2 id="faq-title" className="font-display text-3xl font-bold">
            Questions schools ask us
          </h2>
          <Accordion type="single" collapsible className="mt-6">
            {FAQS.map((faq, index) => (
              <AccordionItem key={faq.question} value={`faq-${index}`}>
                <AccordionTrigger className="text-left">{faq.question}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{faq.answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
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
            <Button asChild variant="signal" size="lg">
              <Link to="/signup">Register your school</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <a href="#calculator">Calculate my price</a>
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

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
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-medium">
                Active pupils
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Monthly price
              </th>
            </tr>
          </thead>
          <tbody>
            {config.tiers.map((tier) => (
              <tr key={tier.id} className="border-b last:border-0">
                <td className="py-2.5 pr-4">{tier.label}</td>
                <td className="py-2.5 pr-4 font-semibold">{formatNaira(tier.amounts[plan])}</td>
              </tr>
            ))}
            <tr>
              <td className="py-2.5 pr-4">Above 1,000 pupils</td>
              <td className="py-2.5 pr-4 text-muted-foreground">Tailored quote, agreed with you</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

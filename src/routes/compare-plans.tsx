import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Building2 } from "lucide-react";

import { Brand } from "@/components/brand";
import { BookDemoDialog } from "@/components/book-demo-dialog";
import { PlanComparison } from "@/components/plan-comparison";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { formatNaira, quote } from "@/lib/billing";
import { DEFAULT_PRICING, pupilBandSentence } from "@/lib/pricing-engine";

export const Route = createFileRoute("/compare-plans")({
  head: () => ({
    meta: [
      { title: "GoGuard · Compare plans and common questions" },
      {
        name: "description",
        content:
          "Compare Basic, Standard and Pro side by side, and read the questions schools ask us most about GoGuard, pricing and school transport.",
      },
      { property: "og:title", content: "GoGuard · Compare plans and common questions" },
      {
        property: "og:description",
        content: "Every feature in each plan, and clear answers to the questions schools ask us.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ComparePlans,
});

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
      "While a journey is running, the bus login on the school's phone sends the bus location, and parents of pupils on that bus see it on a live map. Parents see the bus move only during a journey, from boarding to drop-off, and not an all-day GPS trail of their child.",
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
    answer: `Yes. Standard includes ${DEFAULT_PRICING.includedBuses.standard} buses on the main school. Pro includes ${DEFAULT_PRICING.includedBuses.pro} buses at the main school plus ${DEFAULT_PRICING.extraSchoolBuses} at every extra school, so two schools start with five. Each bus beyond those is ${formatNaira(
      DEFAULT_PRICING.extraBusNaira,
    )} a month on either plan. A bus you retire is not billed.`,
  },
  {
    question: "What happens when pupil enrolment increases?",
    answer:
      "Your price follows your active pupil band. At 80% of your purchased capacity we tell you, at 90% we warn you, and at 100% we ask you to upgrade. Existing journeys and safety alerts keep working throughout the grace period.",
  },
  {
    question: "Can a proprietor manage multiple schools?",
    answer: `Yes, on Pro. Two schools of up to 100 pupils each start at ${formatNaira(
      DEFAULT_PRICING.minimumMonthlyNaira.pro ?? 0,
    )} a month with five buses, two of them paid for inside the base. As pupils are added, each school is charged on its own pupil bands: ${pupilBandSentence(
      DEFAULT_PRICING,
    )}. The second school is ${formatNaira(
      DEFAULT_PRICING.extraSchoolNaira,
    )} a month for its first 100 pupils with ${DEFAULT_PRICING.extraSchoolBuses} buses, and a third or further school is ${formatNaira(
      DEFAULT_PRICING.extraBranchNaira,
    )} with ${DEFAULT_PRICING.extraBranchBuses} buses. Every bus beyond the included ones is ${formatNaira(
      DEFAULT_PRICING.extraBusNaira,
    )} a month. Every school keeps its own pupils, parents, buses, attendance and administrators, with one central bill.`,
  },
  {
    question: "We run several schools but no buses. What do we pay?",
    answer: `Pro No-Bus is ${formatNaira(
      quote("pro", { campuses: 2, noBuses: true }).totalNaira,
    )} a month for two schools of up to 100 pupils each, and ${formatNaira(
      DEFAULT_PRICING.tiers[0]?.amounts.pro ?? 33_300,
    )} for each school after that. The second school is ${formatNaira(
      DEFAULT_PRICING.extraSchoolNaira,
    )} and each further school is ${formatNaira(
      DEFAULT_PRICING.extraBranchNaira,
    )}. It is the same Pro dashboard, branch administrators and one bill, without fleet tools, and no bus is ever charged. Above 100 pupils a school pays the same bands: ${pupilBandSentence(
      DEFAULT_PRICING,
    )}.`,
  },
  {
    question: "Can subscriptions be paid termly?",
    answer:
      "Yes where termly billing is enabled. The calculator shows the termly amount for your school, and any termly discount is shown before you pay.",
  },
  {
    question: "Is there a free month?",
    answer:
      "Yes. Every school that registers gets one free month, on any plan and whatever its pupil count. It is an onboarding promo for now. Nothing is charged automatically when it ends.",
  },
  {
    question: "What happens when a subscription expires?",
    answer:
      "Your records stay safe and the gate keeps scanning. Parent alerts, spreadsheet downloads, bus management and extra schools pause until the plan is paid. Nothing is deleted.",
  },
];

function ComparePlans() {
  const [demoOpen, setDemoOpen] = useState(false);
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
            <Link to="/pricing">Pricing</Link>
          </Button>
          <Button size="sm" onClick={() => setDemoOpen(true)}>
            Request a demo
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        <section className="pt-6 md:pt-10">
          <Button asChild variant="ghost" size="sm" className="-ml-3">
            <Link to="/pricing">
              <ArrowLeft /> Back to pricing
            </Link>
          </Button>
          <h1 className="mt-4 font-display text-4xl font-bold sm:text-5xl">
            Compare plans and common questions.
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Every feature in each plan, side by side, then the questions schools ask us most. When
            you are ready, the calculator on the pricing page gives your exact monthly price.
          </p>
        </section>

        <div className="[&>section]:mt-12">
          <PlanComparison />
        </div>

        <section className="mt-16" aria-labelledby="faq-title">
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
            <Button variant="signal" size="lg" onClick={() => setDemoOpen(true)}>
              Request a demo
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="text-foreground hover:text-foreground"
            >
              <Link to="/pricing">Calculate my price</Link>
            </Button>
          </div>
        </section>
      </main>
      <BookDemoDialog open={demoOpen} onOpenChange={setDemoOpen} />
    </div>
  );
}

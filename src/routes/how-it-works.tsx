import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FolderOpen,
  MapPin,
  PlayCircle,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Brand } from "@/components/brand";
import { BookDemoDialog } from "@/components/book-demo-dialog";
import { SiteFooter } from "@/components/site-footer";
import { Button } from "@/components/ui/button";

/**
 * Drop a recorded walkthrough in `public/` and point this at it
 * (for example "/how-it-works.mp4"). While empty, the chapter buttons
 * jump to the matching step in the written guide below.
 */
const VIDEO_SRC = "";

/** Poster shown until the video is ready. */
const POSTER = "/how-it-works-poster.jpg";

const CONTACT_EMAIL = "admin@goguard.ng";

type Chapter = {
  label: string;
  /** Seconds from the start of the video. */
  seconds: number;
  /** Step section the button opens while there is no video. */
  target: string;
};

const CHAPTERS: Chapter[] = [
  { label: "School setup", seconds: 0, target: "step-school" },
  { label: "Driver app", seconds: 32, target: "step-driver" },
  { label: "Parent app", seconds: 74, target: "step-parent" },
  { label: "Gate and guard", seconds: 112, target: "step-gate" },
  { label: "Fees and reports", seconds: 140, target: "step-fees" },
];

const NEEDS = [
  "A school email address. You become the school admin.",
  "Your class list, for example Nursery 2 and Year 3B.",
  "Names and emails for your office team and guards.",
  "A phone or tablet for the gate and bus scanners.",
] as const;

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function scrollToStep(target: string) {
  document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function Walkthrough() {
  const videoRef = useRef<HTMLVideoElement>(null);

  function jump(chapter: Chapter) {
    if (VIDEO_SRC && videoRef.current) {
      videoRef.current.currentTime = chapter.seconds;
      void videoRef.current.play();
      return;
    }
    scrollToStep(chapter.target);
  }

  return (
    <section
      aria-labelledby="walkthrough-title"
      className="glass mt-10 rounded-[2rem] p-2.5 sm:p-3"
    >
      <div className="relative overflow-hidden rounded-[1.6rem]">
        {VIDEO_SRC ? (
          <video
            ref={videoRef}
            src={VIDEO_SRC}
            poster={POSTER}
            controls
            playsInline
            preload="metadata"
            className="aspect-video w-full bg-black object-cover"
          >
            Your browser cannot play this walkthrough video.
          </video>
        ) : (
          <>
            <img
              src={POSTER}
              alt="A parent shows a QR pass at the school gate while a guard scans it and a school bus waits behind them"
              className="aspect-video w-full object-cover"
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent"
              aria-hidden
            />
            <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
              <PlayCircle className="size-4" /> Walkthrough · in production
            </span>
            <div className="absolute bottom-4 left-4 right-4 sm:bottom-5 sm:left-5">
              <p
                id="walkthrough-title"
                className="font-display text-lg font-bold text-white sm:text-2xl"
              >
                How GoGuard works in about 3 minutes
              </p>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/85 sm:text-sm">
                The video is being recorded. Until it is ready, the chapters below open the same
                steps in the written guide.
              </p>
            </div>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 px-1 pb-1">
        {CHAPTERS.map((chapter) => (
          <button
            key={chapter.label}
            type="button"
            onClick={() => jump(chapter)}
            className="group inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-secondary"
          >
            <span className="rounded-full bg-primary px-2 py-0.5 font-mono text-[11px] font-semibold text-primary-foreground">
              {formatTime(chapter.seconds)}
            </span>
            {chapter.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function Step({
  id,
  number,
  title,
  audience,
  time,
  Icon,
  intro,
  actions,
  tip,
}: {
  id: string;
  number: number;
  title: string;
  audience: string;
  time: string;
  Icon: typeof Check;
  intro: string;
  actions: string[];
  tip: string;
}) {
  return (
    <section id={id} className="glass scroll-mt-24 rounded-3xl p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">
          Step {number}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-medium">
          <Icon className="size-3.5" /> {audience}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-medium text-muted-foreground">
          <Clock className="size-3.5" /> {time}
        </span>
      </div>

      <h3 className="mt-3 font-display text-xl font-bold tracking-tight sm:text-2xl">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{intro}</p>

      <ol className="mt-4 grid gap-3">
        {actions.map((action, index) => (
          <li key={action} className="flex gap-3">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-checkin text-[11px] font-bold text-checkin-foreground">
              {index + 1}
            </span>
            <span className="text-sm leading-relaxed">{action}</span>
          </li>
        ))}
      </ol>

      <p className="mt-4 rounded-2xl border border-dashed border-border bg-secondary/40 p-3 text-xs leading-relaxed text-muted-foreground">
        <strong className="font-semibold text-foreground">Good to know: </strong>
        {tip}
      </p>
    </section>
  );
}

export const Route = createFileRoute("/how-it-works")({
  head: () => ({
    meta: [
      { title: "How GoGuard works · School setup, gate, bus and parent app" },
      {
        name: "description",
        content:
          "A step-by-step walkthrough of GoGuard for new schools: register your school, add pupils and guardians, scan at the gate, run the bus, and see it all in the parent app.",
      },
      {
        property: "og:title",
        content: "How GoGuard works · School setup, gate, bus and parent app",
      },
      {
        property: "og:description",
        content:
          "A step-by-step walkthrough of GoGuard for new schools: register your school, add pupils and guardians, scan at the gate, run the bus, and see it all in the parent app.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HowItWorks,
});

function HowItWorks() {
  const [demoOpen, setDemoOpen] = useState(false);

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div
        className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]"
        aria-hidden
      />

      <header className="sticky top-3 z-30 mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-6xl">
        <div className="glass flex h-14 items-center justify-between rounded-full pl-5 pr-2">
          <Brand />
          <nav className="flex items-center gap-1">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden rounded-full sm:inline-flex"
            >
              <Link to="/pricing">Pricing</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="rounded-full">
              <Link to="/auth">Sign in</Link>
            </Button>
            <Button size="sm" className="rounded-full" onClick={() => setDemoOpen(true)}>
              Book Demo
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4">
        <section className="max-w-2xl pb-4 pt-12 md:pt-16">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            How it works
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight sm:text-5xl">
            One school record. Then the gate, the bus and every parent stay in sync.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Set GoGuard up once. Guards scan at the gate, drivers run the bus, parents follow their
            child's day, and the office sees attendance, fees and reports without chasing anyone.
            Here is the whole flow, step by step.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              asChild
              variant="signal"
              size="lg"
              className="h-12 rounded-full px-6 text-base shadow-pass"
            >
              <Link to="/signup">
                Register your school <ArrowRight />
              </Link>
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="glass h-12 rounded-full px-6 text-base"
              onClick={() => setDemoOpen(true)}
            >
              Book a demo
            </Button>
          </div>
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-checkin" /> One free month for every new school.
          </p>
        </section>

        <Walkthrough />

        <section className="mt-10">
          <h2 className="font-display text-2xl font-bold tracking-tight">Before you start</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Have these ready and setup takes about 15 minutes.
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {NEEDS.map((item) => (
              <div
                key={item}
                className="glass flex items-start gap-3 rounded-2xl px-4 py-3 text-sm"
              >
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-checkin text-checkin-foreground">
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
                <span className="leading-relaxed">{item}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="mt-12">
          <h2 className="font-display text-2xl font-bold tracking-tight">
            Set up once, then it runs itself
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Every step below says who does it and how long it takes. Skip nothing, but do not worry
            about getting everything perfect on day one.
          </p>
        </div>

        <div className="mt-6 grid gap-4">
          <Step
            id="step-school"
            number={1}
            title="Register your school"
            audience="School office"
            time="About 5 minutes"
            Icon={Users}
            intro="You create the school, become its admin, and switch on the classes you run."
            actions={[
              "Open Register your school and sign up with a school email address. Choose a password; you become the school admin.",
              "Add the classes you run, for example Nursery 2 or Year 3B, and tick the classes parents may choose when they register. Parents can only pick a class your school ticked.",
              "Invite your office team and guards from Team. Each person gets a sign-in link, and you can give them an admin or guard role.",
              "Add your school's branch details and finish. New schools get one free month; after that, pick Basic, Standard or Pro on the pricing page.",
            ]}
            tip="If a plan lapses, emails and school transport pause while pupils and records stay safe. Paying the plan switches everything back on."
          />

          <Step
            id="step-pupils"
            number={2}
            title="Add pupils and their guardians"
            audience="School office"
            time="About 10 minutes"
            Icon={FolderOpen}
            intro="One pupil record carries the class, the guardians who may pick the child up, and the QR passes."
            actions={[
              "Add each pupil with their class and a parent email address, or share the branch registration link so parents register themselves and you approve the class.",
              "Parents register up to four trusted guardians for their child: mother, father, grandparent, nanny, driver and so on. Each guardian gets a personal QR pass.",
              "The pass is bound to that child's name, class and photo. If any of them changes, the database issues a new pass automatically.",
              "Keep an eye on classes as parents register. Missing pupils and duplicate registrations stand out straight away, so you can fix them early.",
            ]}
            tip="A pass is personal to one guardian and one child. Never let a parent reuse a screenshot or pass it to someone else."
          />

          <Step
            id="step-gate"
            number={3}
            title="Scan passes at the gate"
            audience="Guard"
            time="Every drop-off and pick-up"
            Icon={ShieldCheck}
            intro="The guard scans, sees who the guardian is, and records the drop-off or pick-up in one tap."
            actions={[
              "Sign in and open the Gate scanner. There is no menu; guard sign-in goes straight to the scanner, and the dashboard scanner uses the same verification flow.",
              "Scan the guardian's QR pass. The screen shows the child's name and photo, the guardian's photo, and whether this guardian is allowed to take the child home.",
              "Tap Check in for drop-off or Check out for pick-up. The record is saved and the parent gets an email straight away.",
              "If a guardian has no pass or the screen does not match, follow your school's policy: check with the office before releasing the child.",
            ]}
            tip="If you allow drop-ins, only gate scans by an approved member are accepted. Someone with no pass and no approval should never take a child home."
          />

          <Step
            id="step-driver"
            number={4}
            title="Run the school bus"
            audience="Driver"
            time="First trip"
            Icon={Bus}
            intro="The driver sees one bus, boards pupils on the app, and parents get told when the bus is near and when their child is on board."
            actions={[
              "Sign in to the Bus app with your driver account. You only see your own bus and its pupils, never another school's.",
              "Start the trip, then mark pupils as they board or scan their passes as they enter.",
              "End the trip when the last pupil is dropped off. Attendance is built from the gate scans and the bus logs, so nothing is marked by hand.",
              "When a parent asks where the bus is, ask an admin to request the bus location. Drivers never upload a location and never see parent contact details.",
            ]}
            tip="Bus is here and late pick-up alerts are push-only. Adding a bus is blocked until the school's transport payment is active."
          />

          <Step
            id="step-parent"
            number={5}
            title="Follow your child's day"
            audience="Parent"
            time="About 1 minute"
            Icon={MapPin}
            intro="Parents install the app once, add their trusted guardians, then see the child's status without calling the school."
            actions={[
              "Open the link your school sent and register your trusted guardians, up to four people you trust to drop off and pick up your child.",
              "Add GoGuard to your home screen and sign in. You stay signed in for 30 days unless you clear the Keep me signed in box.",
              "The status screen shows whether your child is at school, on the bus, or has been picked up, plus the recent drop-off and pick-up records.",
              "You get an email when your child is dropped off or picked up, and a push alert when the school bus is near.",
            ]}
            tip="Your QR pass is only for you and your child. Do not share a photo of it; the gate matches it against your child and your photo."
          />

          <Step
            id="step-fees"
            number={6}
            title="Track attendance, fees and reports"
            audience="Admin"
            time="A few minutes a week"
            Icon={FileSpreadsheet}
            intro="The office stops marking attendance by hand and can see exactly who has paid."
            actions={[
              "Attendance fills itself from gate scans and bus logs. Open Attendance to see who came in, who left and who was on the bus.",
              "Open Finance to see each family's balance. Parents pay by card, bank transfer or USSD through Paystack, and a payment updates the family's balance once it settles.",
              "Open Reports for class and branch reports. Download all your classes to Excel in one click for your records.",
              "Keep Team and Settings tidy: roles decide who sees finance, who scans and who only runs the bus.",
            ]}
            tip="Admins can approve drop-ins and request bus locations. Guards only scan, drivers only run their bus, and parents only see their own child."
          />
        </div>

        <section className="mt-12">
          <h2 className="font-display text-2xl font-bold tracking-tight">
            Your first week with GoGuard
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              {
                day: "Day 1",
                line: "Register your school, add your classes, and invite your office team.",
              },
              {
                day: "Day 1",
                line: "Invite your guards and show them the gate scanner once.",
              },
              {
                day: "Days 1 to 3",
                line: "Add pupils and send parent invites so guardians can register.",
              },
              {
                day: "Day 3",
                line: "Use passes at the gate alongside your paper list and check the photos match.",
              },
              {
                day: "Week 1",
                line: "Run the first bus trip with the driver app and watch the parent alerts arrive.",
              },
              {
                day: "End of week 1",
                line: "Check attendance and reports, then choose Basic, Standard or Pro.",
              },
            ].map((item) => (
              <div key={item.line} className="glass rounded-2xl p-4">
                <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                  {item.day}
                </p>
                <p className="mt-2 text-sm leading-relaxed">{item.line}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 pb-16">
          <div className="glass rounded-3xl p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold tracking-tight">
              Want us to walk your school through it?
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
              We can set up one class with you, show your guards the scanner, and run a first bus
              trip together. One free month for every new school.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                asChild
                variant="signal"
                size="lg"
                className="h-12 rounded-full px-6 text-base shadow-pass"
              >
                <Link to="/signup">
                  Register your school <ArrowRight />
                </Link>
              </Button>
              <Button
                size="lg"
                className="h-12 rounded-full px-6 text-base"
                onClick={() => setDemoOpen(true)}
              >
                Book Demo
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="glass h-12 rounded-full px-6 text-base"
              >
                <a href={`mailto:${CONTACT_EMAIL}`}>Email {CONTACT_EMAIL}</a>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter onBookDemo={() => setDemoOpen(true)} />
      <BookDemoDialog open={demoOpen} onOpenChange={setDemoOpen} />
    </div>
  );
}

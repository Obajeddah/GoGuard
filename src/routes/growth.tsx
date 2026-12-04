import { createFileRoute, Link } from "@tanstack/react-router";

import { Brand } from "@/components/brand";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/growth")({
  head: () =>
    pageSeo({
      title: "GoGuard Growth Partner Program",
      description:
        "Join the GoGuard Growth Partner program and earn commissions by bringing schools to GoGuard.",
      path: "/growth",
    }),
  component: GrowthLanding,
});

const PERKS = [
  {
    title: "What you'll do",
    items: [
      "Introduce GoGuard to schools in your assigned territory.",
      "Help school administrators get started with registration and onboarding.",
      "Follow up to ensure schools stay active and renew.",
    ],
  },
  {
    title: "How you earn",
    items: [
      "10% commission on every new school subscription you bring in.",
      "5% recurring commission for up to 3 renewal cycles.",
      "Bonus: Schools with 200+ pupils earn an extra payout.",
    ],
  },
  {
    title: "Training & support",
    items: [
      "You'll receive an invitation to an online onboarding seminar.",
      "The date and time will be emailed to you after your account is approved.",
      "Dedicated support channel for partner questions.",
    ],
  },
  {
    title: "Territory coverage",
    items: [
      "You'll be assigned a territory (state/LGA).",
      "Focus your outreach on schools within that area.",
      "Schools with larger pupil counts earn higher bonuses.",
    ],
  },
];

export function GrowthLanding() {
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
            <Link to="/login" className="inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground">
              Sign in
            </Link>
            <Link to="/register" className="inline-flex h-8 items-center justify-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90">
              Register
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4">
        <section className="pb-16 pt-12 md:pt-20">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            GoGuard Growth Partner Program
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            Earn commissions by helping schools discover GoGuard. As a Growth Partner, you
            introduce schools in your territory to GoGuard and earn on every subscription.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register" className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-base font-medium text-primary-foreground hover:bg-primary/90">
              Register as a partner
            </Link>
            <Link to="/login" className="inline-flex h-12 items-center justify-center rounded-full border border-input bg-background px-6 text-base font-medium shadow-sm hover:bg-accent hover:text-accent-foreground">
              Sign in to your dashboard
            </Link>
          </div>
        </section>

        <section className="grid gap-4 pb-20 sm:grid-cols-2">
          {PERKS.map((perk) => (
            <div key={perk.title} className="glass rounded-3xl p-6">
              <h2 className="font-display text-xl font-bold">{perk.title}</h2>
              <ul className="mt-3 space-y-2">
                {perk.items.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
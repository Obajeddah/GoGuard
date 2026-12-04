import { Link } from "@tanstack/react-router";

export const PERKS = [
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
    <section className="pb-16 pt-12 md:pt-20">
      <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
        GoGuard Growth Partner Program
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Earn commissions by helping schools discover GoGuard. As a Growth Partner, you
        introduce schools in your territory to GoGuard and earn on every subscription.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/growth/register" className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-base font-medium text-primary-foreground hover:bg-primary/90">
          Register as a partner
        </Link>
        <Link to="/growth/login" className="inline-flex h-12 items-center justify-center rounded-full border border-input bg-background px-6 text-base font-medium shadow-sm hover:bg-accent hover:text-accent-foreground">
          Sign in to your dashboard
        </Link>
      </div>

      <section className="mt-12 grid gap-4 sm:grid-cols-2">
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
    </section>
  );
}

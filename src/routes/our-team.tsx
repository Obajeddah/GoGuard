import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, HeartHandshake, Code2, ShieldCheck, School } from "lucide-react";

import { PublicShell } from "@/components/public-shell";
import { Button } from "@/components/ui/button";
import { pageSeo } from "@/lib/seo";

const CONTACT_EMAIL = "admin@goguard.ng";

/**
 * Add real names and photos to these cards when the team is ready.
 * Keep the copy about what each person does.
 */
const TEAM = [
  {
    Icon: School,
    role: "School success",
    line: "Works with school owners and office teams to set up classes, pupils and guardians, and to train guards on the gate.",
  },
  {
    Icon: Code2,
    role: "Product and engineering",
    line: "Builds the dashboard, the gate and bus scanners, and the parent app, from the QR pass to the parent alerts.",
  },
  {
    Icon: ShieldCheck,
    role: "Trust and safety",
    line: "Reviews how passes are bound to a child, how photos are kept private, and how schools handle drop-ins and pick-ups.",
  },
] as const;

export const Route = createFileRoute("/our-team")({
  head: () =>
    pageSeo({
      title: "Our team · GoGuard",
      description:
        "The small team behind GoGuard, building school management and child safety tools with Nigerian private schools.",
      path: "/our-team",
    }),
  component: TeamPage,
});

function TeamPage() {
  return (
    <PublicShell>
      <article className="space-y-8">
        <header className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Team</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            A small team building with schools, not just for them.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            GoGuard started with a simple question from a school owner: how do we know, at the
            gate, that the person collecting this child is really allowed to? Everything we build
            comes back to that moment, and to the parent waiting at home for a message that their
            child is safe.
          </p>
        </header>

        <section className="grid gap-3 sm:grid-cols-3">
          {TEAM.map(({ Icon, role, line }) => (
            <div key={role} className="glass rounded-3xl p-5">
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10">
                <Icon className="size-5 text-primary" />
              </span>
              <p className="mt-4 font-display text-lg font-bold">{role}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{line}</p>
            </div>
          ))}
        </section>

        <section className="glass rounded-3xl p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-checkin text-checkin-foreground">
              <HeartHandshake className="size-5" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight">
                Built alongside school owners, guards and drivers
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Every school runs its gate a little differently: some keep a paper list, some allow
                drop-ins, some run several buses. We sit with schools, watch a real drop-off and a
                real bus run, and change GoGuard around what actually happens at the gate.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                If you run a school and want to help shape the next version, we would love to hear
                from you.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  asChild
                  variant="signal"
                  className="rounded-full shadow-pass"
                >
                  <a href={`mailto:${CONTACT_EMAIL}?subject=Working with GoGuard`}>
                    Email the team <ArrowRight />
                  </a>
                </Button>
                <Button asChild variant="outline" className="glass rounded-full">
                  <Link to="/how-it-works">See how it works</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </article>
    </PublicShell>
  );
}

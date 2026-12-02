import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PublicShell } from "@/components/public-shell";
import { pageSeo } from "@/lib/seo";

const CONTACT_EMAIL = "admin@goguard.ng";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-xl font-bold tracking-tight">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

export const Route = createFileRoute("/terms")({
  head: () =>
    pageSeo({
      title: "Terms and agreement · GoGuard",
      description:
        "The agreement between GoGuard and the schools that use it: accounts, roles, acceptable use, pupil data, plans and payments, availability and liability.",
      path: "/terms",
    }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <PublicShell>
      <article className="space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Legal</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Terms and agreement
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            These terms are the agreement between GoGuard and the school that registers an account,
            and the staff and parents who use it. By registering a school or using GoGuard, you agree
            to them.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: 1 December 2026</p>
        </header>

        <Section title="Your account and roles">
          <p>
            The person who registers a school becomes its admin and is responsible for the account.
            Admins invite staff, choose roles, and keep names, classes, pupil records and guardian
            details accurate. Keep sign-in details private, and tell us at once if an account is
            compromised.
          </p>
          <p>
            School accounts must use a school email address. Roles decide what each person can do:
            admins manage the school, guards scan at the gate, drivers run their own bus, and parents
            see only their own child.
          </p>
        </Section>

        <Section title="Acceptable use">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Use GoGuard only for your own school and the children in its care.</li>
            <li>
              Never share a guardian's QR pass, upload another child's photo, or try to bypass gate
              checks.
            </li>
            <li>
              Do not copy, scrape, resell or attempt to break the service, or use it to send spam.
            </li>
            <li>
              Follow your school's child safety policy. GoGuard supports your staff; it does not
              replace their judgement.
            </li>
          </ul>
        </Section>

        <Section title="Pupils and guardians">
          <p>
            Your school is responsible for the pupil and guardian records it adds, and for having the
            right to add them. GoGuard processes those records on the school's behalf, as described in
            our Privacy policy. Parents and guardians should contact the school to see or correct a
            child's record.
          </p>
        </Section>

        <Section title="Plans and payments">
          <p>
            New schools get one free month. After that, the school chooses a plan on the pricing page
            and pays for each period. Payments are one-off charges for the period, not automatic card
            subscriptions, and are handled by Paystack.
          </p>
          <p>
            If a plan is not paid, emails and school transport pause while pupil records stay safe.
            Paying the plan switches them back on. Prices and limits are shown on the pricing page and
            may change; we will tell school admins before a change applies to them.
          </p>
        </Section>

        <Section title="Availability and changes">
          <p>
            We work to keep GoGuard available and to fix problems quickly, but the service may be
            interrupted for maintenance or by events outside our control. We may improve, change or
            retire features; we will give school admins reasonable notice of changes that affect their
            day-to-day use.
          </p>
        </Section>

        <Section title="Liability">
          <p>
            To the extent the law allows, GoGuard is not liable for indirect or consequential loss,
            or for loss that comes from a school's own records, decisions or use of the service.
            Nothing in these terms limits liability that cannot be limited by law. Your school remains
            responsible for the safety decisions its staff make.
          </p>
        </Section>

        <Section title="Ending the agreement">
          <p>
            A school can stop using GoGuard at any time and ask for an export of its data. We may
            suspend an account that breaks these terms, and we will explain why. When an account
            closes, we handle its data as described in our Privacy policy.
          </p>
        </Section>

        <Section title="Governing law">
          <p>
            These terms are governed by the laws of the Federal Republic of Nigeria. If a dispute
            cannot be settled between us, it will be handled by the courts of Nigeria.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about these terms can go to{" "}
            <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>
      </article>
    </PublicShell>
  );
}

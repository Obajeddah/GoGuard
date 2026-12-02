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

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageSeo({
      title: "Privacy policy · GoGuard",
      description:
        "What GoGuard collects, why, who can see it, how long it is kept, and how schools, parents and guardians can ask about their data.",
      path: "/privacy",
    }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <PublicShell>
      <article className="space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Legal</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Privacy policy
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            GoGuard keeps school records, gate scans and parent alerts in one place. This page
            explains what we collect, why we collect it, and who can see it. It applies to the
            GoGuard website, the school dashboard, the guard and driver apps, and the parent app.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: 1 December 2026</p>
        </header>

        <Section title="Who is responsible for the data">
          <p>
            Your school decides what pupil and guardian information it collects, so the school is
            responsible for that data. GoGuard processes it on the school's behalf and only for the
            school's account. For account, billing and security data, GoGuard is responsible.
          </p>
        </Section>

        <Section title="What we collect">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong className="text-foreground">School and staff:</strong> school name, branch,
              staff names, email addresses, roles and sign-in details.
            </li>
            <li>
              <strong className="text-foreground">Pupils:</strong> name, class, pupil identifier and
              photo.
            </li>
            <li>
              <strong className="text-foreground">Guardians:</strong> name, relationship to the
              child, photo, email address and phone number. Contact details are encrypted before
              they are stored.
            </li>
            <li>
              <strong className="text-foreground">Safety records:</strong> gate check-ins and
              check-outs, who scanned which child, bus trips, boarding records and notices.
            </li>
            <li>
              <strong className="text-foreground">Payments:</strong> plan, amount, payment reference
              and status. Card details are handled by Paystack and are never stored by GoGuard.
            </li>
            <li>
              <strong className="text-foreground">Technical:</strong> device and browser type, IP
              address, push subscription and security logs.
            </li>
          </ul>
        </Section>

        <Section title="Why we use it">
          <p>
            We use this information to run the school's GoGuard account: to verify guardians at the
            gate, record drop-offs and pick-ups, show parents their child's status, track school
            buses, build attendance, process plan payments, answer support requests, and keep the
            service secure.
          </p>
        </Section>

        <Section title="Who can see it">
          <p>
            Data is scoped to one school. Within a school, roles decide what each person sees:
            admins see the school, guards scan at the gate, drivers see their own bus, and parents
            see only their own child. Photos are shown through private, time-limited links, not
            public URLs.
          </p>
          <p>
            We do not sell personal data. We share it only with the services that help us run
            GoGuard: our database, sign-in and file storage provider, Paystack for payments, our
            email provider for school and parent emails, our push notification service, and our
            hosting provider. They process the data only to provide those services.
          </p>
        </Section>

        <Section title="Children's data">
          <p>
            Schools add pupil records and decide which guardians may collect a child. We do not
            create pupil records ourselves, and we do not use children's data for advertising.
            Parents and guardians should contact their school to see or correct their child's
            record; the school can then use GoGuard's tools to make the change.
          </p>
        </Section>

        <Section title="How long we keep it">
          <p>
            We keep school data while the school's account is active. If a school closes its
            account, it can ask us for an export and for deletion. We may keep limited records where
            the law requires it, and backups may take a short time to expire.
          </p>
        </Section>

        <Section title="Keeping it safe">
          <p>
            GoGuard uses HTTPS, separate access rules for each school and role, a private photo
            bucket with signed links, encryption for contact details, and optional multi-factor
            authentication for staff. No system is perfect, so tell us straight away if you think
            an account or a pass has been compromised.
          </p>
        </Section>

        <Section title="Your choices">
          <p>
            You can ask to see, correct or delete the data your school holds in GoGuard by contacting
            your school office. For account, billing or security questions, email{" "}
            <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            . Parents can turn off push alerts on their device at any time; emails from the school
            are part of the service.
          </p>
        </Section>

        <Section title="Changes to this policy">
          <p>
            If we change how GoGuard handles data, we will update this page and the date at the top.
            Significant changes will be shared with school admins.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about privacy can go to{" "}
            <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
            . We will reply as soon as we can.
          </p>
        </Section>
      </article>
    </PublicShell>
  );
}

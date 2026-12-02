import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Instagram, Linkedin, Mail, Twitter } from "lucide-react";

import { BookDemoDialog } from "@/components/book-demo-dialog";
import { openCookieSettings } from "@/components/cookie-consent";
import { Button } from "@/components/ui/button";

const CONTACT_EMAIL = "admin@goguard.ng";

/** Replace the "#" with the real profile links when the accounts are ready. */
const SOCIALS = [
  { label: "GoGuard on X", href: "#", Icon: Twitter },
  { label: "GoGuard on Instagram", href: "#", Icon: Instagram },
  { label: "GoGuard on LinkedIn", href: "#", Icon: Linkedin },
] as const;

const FOOTER_LINKS = [
  { label: "How it works", to: "/how-it-works" },
  { label: "Pricing", to: "/pricing" },
  { label: "Privacy policy", to: "/privacy" },
  { label: "Terms and agreement", to: "/terms" },
  { label: "Our team", to: "/our-team" },
] as const;

/**
 * Shared public footer. Pass `onBookDemo` when the page already owns a demo
 * dialog; otherwise the footer opens its own.
 */
export function SiteFooter({ onBookDemo }: { onBookDemo?: () => void } = {}) {
  const [demoOpen, setDemoOpen] = useState(false);
  const openDemo = () => {
    if (onBookDemo) onBookDemo();
    else setDemoOpen(true);
  };

  return (
    <footer className="mx-auto mb-4 w-[calc(100%-1.5rem)] max-w-6xl">
      <div className="glass rounded-3xl px-5 py-4 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>© {new Date().getFullYear()} GoGuard</span>
          <nav className="flex flex-wrap gap-x-4 gap-y-2">
            {FOOTER_LINKS.map(({ label, to }) => (
              <Link key={to} to={to} className="hover:text-foreground">
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={openCookieSettings}
              className="hover:text-foreground"
            >
              Cookie settings
            </button>
          </nav>
          <span className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openDemo}
              className="hover:text-foreground"
            >
              Book Demo
            </button>
            <Link to="/auth" className="hover:text-foreground">
              Sign in
            </Link>
          </span>
          <span className="flex items-center gap-2">
            {SOCIALS.map(({ label, href, Icon }) => (
              <a
                key={label}
                href={href}
                aria-label={label}
                title={label}
                className="rounded-full border p-2 transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Icon className="size-4" />
              </a>
            ))}
          </span>
        </div>
        <div className="mt-3 border-t pt-3">
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="inline-flex items-center gap-2 hover:text-foreground"
          >
            <Mail className="size-4" /> {CONTACT_EMAIL}
          </a>
        </div>
      </div>
      {!onBookDemo ? <BookDemoDialog open={demoOpen} onOpenChange={setDemoOpen} /> : null}
    </footer>
  );
}
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

const STORAGE_KEY = "goguard.cookie-consent";
const SETTINGS_EVENT = "goguard:open-cookie-settings";

type Choices = {
  analytics: boolean;
  preferences: boolean;
};

type StoredConsent = Choices & {
  version: 1;
  decidedAt: string;
};

/** Footer links call this to let people change their choice later. */
export function openCookieSettings() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SETTINGS_EVENT));
  }
}

function readConsent(): StoredConsent | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredConsent>;
    if (parsed.version !== 1) return null;
    return {
      version: 1,
      decidedAt: typeof parsed.decidedAt === "string" ? parsed.decidedAt : "",
      analytics: parsed.analytics === true,
      preferences: parsed.preferences === true,
    };
  } catch {
    return null;
  }
}

function saveConsent(choices: Choices) {
  const record: StoredConsent = {
    version: 1,
    decidedAt: new Date().toISOString(),
    ...choices,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Private mode or storage full: the choice still holds for this visit.
  }
}

const CATEGORIES: {
  key: "necessary" | "preferences" | "analytics";
  title: string;
  body: string;
}[] = [
  {
    key: "necessary",
    title: "Necessary",
    body: "Signing in, keeping your session safe, gate passes and the pages you ask for. Without these, GoGuard cannot work.",
  },
  {
    key: "preferences",
    title: "Preferences",
    body: "Remembers choices like your school, your last screen and whether we keep you signed in for 30 days.",
  },
  {
    key: "analytics",
    title: "Analytics",
    body: "Helps us see which pages are used and where people get stuck, so we can make GoGuard clearer. Nothing here identifies a pupil.",
  },
];

export function CookieConsent() {
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [choices, setChoices] = useState<Choices>({
    analytics: false,
    preferences: false,
  });

  useEffect(() => {
    const stored = readConsent();
    setChecked(true);
    if (!stored) {
      setOpen(true);
      return;
    }
    setChoices({ analytics: stored.analytics, preferences: stored.preferences });
  }, []);

  useEffect(() => {
    const reopen = () => {
      setExpanded(true);
      setOpen(true);
    };
    window.addEventListener(SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(SETTINGS_EVENT, reopen);
  }, []);

  const decide = (next: Choices) => {
    setChoices(next);
    saveConsent(next);
    setOpen(false);
    setExpanded(false);
  };

  const isPwa =
    typeof window !== "undefined" && /^\/(parent|bus-app|gate-scanner)(\/|$)/.test(window.location.pathname);
  if (isPwa || !checked || !open) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 px-3 pb-3 sm:px-6 sm:pb-6">
      <section
        aria-label="Cookie choices"
        className="glass-strong mx-auto w-full max-w-3xl rounded-3xl p-5 shadow-pass sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-xl">
            <h2 className="font-display text-lg font-semibold text-foreground">
              Cookies on GoGuard
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              We use cookies to keep you signed in and to see how the site is used. You can accept
              all, reject everything that is not strictly needed, or pick what you are happy with.{" "}
              <a href="/privacy" className="underline underline-offset-2 hover:text-foreground">
                Read our privacy policy
              </a>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {expanded ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setExpanded(true)}
              >
                Manage preferences
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => decide({ analytics: false, preferences: false })}
            >
              Reject non-essential
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => decide({ analytics: true, preferences: true })}
            >
              Accept all
            </Button>
          </div>
        </div>

        {expanded ? (
          <div className="mt-4 border-t border-border pt-4">
            <ul className="space-y-3">
              {CATEGORIES.map(({ key, title, body }) => {
                const necessary = key === "necessary";
                return (
                  <li
                    key={key}
                    className="flex items-start justify-between gap-4 rounded-2xl bg-card/60 p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-foreground">{title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{body}</p>
                    </div>
                    {necessary ? (
                      <span className="mt-1 shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                        Always on
                      </span>
                    ) : (
                      <Switch
                        className="mt-1 shrink-0"
                        checked={key === "preferences" ? choices.preferences : choices.analytics}
                        onCheckedChange={(value) =>
                          setChoices((prev) =>
                            key === "preferences"
                              ? { ...prev, preferences: value }
                              : { ...prev, analytics: value },
                          )
                        }
                        aria-label={`Allow ${title.toLowerCase()} cookies`}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <Button type="button" size="sm" onClick={() => decide(choices)}>
                Save my choices
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

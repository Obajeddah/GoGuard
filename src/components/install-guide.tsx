import { useEffect, useState } from "react";
import { ChevronDown, Smartphone } from "lucide-react";

import { AndroidPicture, IosPicture } from "@/components/parent-install-guide";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Platform = "ios" | "android" | "other";

/** True while the page is open from its home-screen icon. */
export function openedAsApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
        {n}
      </span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/**
 * Same first-visit help the parent app offers, for the phone-only apps: save the
 * icon to the home screen and open it from there. One row until tapped, and it
 * never comes back once dismissed.
 */
export function InstallGuide({
  appName,
  blurb,
  storageKey,
  className,
  startOpen = true,
}: {
  appName: string;
  blurb: string;
  storageKey: string;
  className?: string;
  /** Open the steps straight away, or wait for a tap (phone apps with a big action button). */
  startOpen?: boolean;
}) {
  const [platform, setPlatform] = useState<Platform>("other");
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(storageKey) === "1";
    } catch {
      // Private browsing can block storage: the guide just shows each visit.
    }
    if (openedAsApp() || dismissed) return;

    const ua = navigator.userAgent;
    const ios =
      /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
    setPlatform(ios ? "ios" : /Android/i.test(ua) ? "android" : "other");
    setOpen(startOpen);
    setVisible(true);
  }, [storageKey, startOpen]);

  if (!visible) return null;

  function dismiss() {
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // Nothing to save; it simply shows again next time.
    }
    setVisible(false);
  }

  const isIos = platform === "ios";
  const device = isIos ? "iPhone" : platform === "android" ? "Android phone" : "phone";

  return (
    <Card className={cn("border-primary/30 bg-primary/5", className)}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <Smartphone className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            Put {appName} on your {device}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{blurb}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          aria-label={open ? "Hide the steps" : "Show the steps"}
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </Button>
      </div>

      {open && (
        <CardContent className="space-y-3 pt-3 text-sm">
          <div className="flex items-start gap-3">
            {isIos ? <IosPicture /> : <AndroidPicture />}
            <ol className="min-w-0 flex-1 space-y-1.5">
              {isIos ? (
                <>
                  <Step n={1}>
                    Open this page in Safari, then tap the share square at the bottom.
                  </Step>
                  <Step n={2}>Tap “Add to Home Screen”, then tap “Add”.</Step>
                  <Step n={3}>
                    Close Safari and open {appName} from the new icon on your Home Screen.
                  </Step>
                </>
              ) : (
                <>
                  <Step n={1}>
                    Open this page in Chrome, then tap the three dots at the top right.
                  </Step>
                  <Step n={2}>Tap “Add to Home screen”, then tap “Add”.</Step>
                  <Step n={3}>
                    Close Chrome and open {appName} from the new icon on your Home Screen.
                  </Step>
                </>
              )}
            </ol>
          </div>

          <button
            type="button"
            onClick={dismiss}
            className="mx-auto block text-xs font-medium text-muted-foreground underline-offset-2 hover:underline"
          >
            Done, hide this
          </button>
        </CardContent>
      )}
    </Card>
  );
}

import { useEffect, useState } from "react";

import { GuardOrb } from "./guard-orb";
import { GuardPanel } from "./guard-panel";

/**
 * The persistent Guard entry point.
 *
 * It lives in the app shell, so the conversation survives navigation and merely
 * minimising the panel. It only renders for signed-in school administrators; the
 * server enforces the same rule independently.
 */
export function GuardLauncher() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const openGuard = () => setOpen(true);
    window.addEventListener("goguard:open-guard", openGuard);
    return () => window.removeEventListener("goguard:open-guard", openGuard);
  }, []);

  return (
    <>
      <GuardPanel open={open} onClose={() => setOpen(false)} />
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ask Guard, the GoGuard assistant"
          className="guard-launcher fixed bottom-5 right-4 z-40 inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-ink py-2 pl-2 pr-4 text-ink-foreground shadow-xl transition hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:bottom-6 sm:right-6"
        >
          <GuardOrb size={30} />
          <span className="text-sm font-semibold tracking-tight">Ask Guard</span>
        </button>
      )}
    </>
  );
}

import { useEffect } from "react";

import { AppShell } from "@/components/app-shell";
import { GateScanner } from "@/components/gate-scanner";
import { InstallGuide } from "@/components/install-guide";

/**
 * The guard's phone app. Both `/gate-scanner` and the older `/scanner` link
 * render this, so saving the scanner from either page installs the guard
 * manifest and the offline service worker instead of the admin app.
 */
export function GuardApp() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/guard-sw.js", { scope: "/gate-scanner", updateViaCache: "none" })
      .then((reg) => reg.update())
      .catch(() => {
        // Saving to the home screen still works; only the saved copy is skipped.
      });
  }, []);

  return (
    <AppShell tone="dark">
      <InstallGuide
        appName="GoGuard Guard"
        blurb="Save the scanner to this phone. It opens straight on the gate scanner every time."
        storageKey="goguard_guard_guide_dismissed"
        className="mb-4"
      />
      <GateScanner />
    </AppShell>
  );
}

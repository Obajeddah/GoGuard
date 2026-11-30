import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { GateScanner } from "@/components/gate-scanner";
import { InstallGuide } from "@/components/install-guide";

export const Route = createFileRoute("/_authenticated/gate-scanner")({
  head: () => ({
    meta: [
      { title: "Guard gate scanner · GoGuard" },
      { name: "description", content: "Scan and verify guardian QR passes at the school gate." },
      { property: "og:title", content: "Guard gate scanner · GoGuard" },
      {
        property: "og:description",
        content: "Scan and verify guardian QR passes at the school gate.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "GoGuard Guard" },
    ],
  }),
  component: GuardApp,
});

function GuardApp() {
  // Saving the guard app installs only the scanner, so the icon always opens
  // straight on the camera and never on a school dashboard.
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

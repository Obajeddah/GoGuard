import { createFileRoute } from "@tanstack/react-router";

import { GuardApp } from "@/components/guard-app";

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

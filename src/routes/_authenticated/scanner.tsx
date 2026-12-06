import { createFileRoute } from "@tanstack/react-router";

import { GuardApp } from "@/components/guard-app";

// The older `/scanner` link stays for bookmarks and the assistant's route
// list, but it renders the same guard phone app so saving from it installs the
// guard manifest and offline worker rather than the admin shell.
export const Route = createFileRoute("/_authenticated/scanner")({
  head: () => ({
    meta: [
      { title: "Gate scanner · GoGuard" },
      { name: "description", content: "Scan and verify guardian QR passes at the school gate." },
      { property: "og:title", content: "Gate scanner · GoGuard" },
      {
        property: "og:description",
        content: "Scan and verify guardian QR passes at the school gate.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GuardApp,
});

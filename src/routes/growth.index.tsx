import { createFileRoute } from "@tanstack/react-router";

import { GrowthLanding } from "@/components/growth-landing";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/growth/")({
  head: () =>
    pageSeo({
      title: "GoGuard Growth Partner Program",
      description:
        "Join the GoGuard Growth Partner program and earn commissions by bringing schools to GoGuard.",
      path: "/growth",
    }),
  component: GrowthLanding,
});
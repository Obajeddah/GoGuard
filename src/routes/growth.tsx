import { createFileRoute, Outlet } from "@tanstack/react-router";

import { Brand } from "@/components/brand";
import { pageSeo } from "@/lib/seo";

export const Route = createFileRoute("/growth")({
  head: () =>
    pageSeo({
      title: "GoGuard Growth Partner Program",
      description:
        "Join the GoGuard Growth Partner program and earn commissions by bringing schools to GoGuard.",
      path: "/growth",
    }),
  component: GrowthLayout,
});

function GrowthLayout() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden />

      <header className="sticky top-3 z-30 mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-6xl">
        <div className="glass flex h-14 items-center gap-3 rounded-full pl-5 pr-4">
          <Brand />
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700">
            <span className="size-1.5 rounded-full bg-blue-600" aria-hidden />
            Partner
          </span>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl flex-1 px-4">
        <Outlet />
      </main>
    </div>
  );
}

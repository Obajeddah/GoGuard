import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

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
        <div className="glass flex h-14 items-center justify-between rounded-full pl-5 pr-2">
          <Brand />
          <nav className="flex items-center gap-1">
            <Link
              to="/growth"
              className="inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground"
            >
              Home
            </Link>
            <Link
              to="/growth/dashboard"
              className="inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground"
            >
              Dashboard
            </Link>
            <Link
              to="/growth/login"
              className="inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground"
            >
              Sign in
            </Link>
            <Link
              to="/growth/register"
              className="inline-flex h-8 items-center justify-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              Register
            </Link>
          </nav>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl flex-1 px-4">
        <Outlet />
      </main>
    </div>
  );
}

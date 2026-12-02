import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { Brand } from "@/components/brand";
import { BookDemoDialog } from "@/components/book-demo-dialog";
import { SiteFooter } from "@/components/site-footer";
import { Button } from "@/components/ui/button";

/** Shared frame for the public pages linked from the footer. */
export function PublicShell({ children }: { children: ReactNode }) {
  const [demoOpen, setDemoOpen] = useState(false);

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div
        className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]"
        aria-hidden
      />

      <header className="sticky top-3 z-30 mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-6xl">
        <div className="glass flex h-14 items-center justify-between rounded-full pl-5 pr-2">
          <Brand />
          <nav className="flex items-center gap-1">
            <Button asChild variant="ghost" size="sm" className="rounded-full">
              <Link to="/how-it-works">How it works</Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden rounded-full sm:inline-flex"
            >
              <Link to="/pricing">Pricing</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="rounded-full">
              <Link to="/auth">Sign in</Link>
            </Button>
            <Button size="sm" className="rounded-full" onClick={() => setDemoOpen(true)}>
              Book Demo
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:py-16">{children}</main>

      <SiteFooter onBookDemo={() => setDemoOpen(true)} />
      <BookDemoDialog open={demoOpen} onOpenChange={setDemoOpen} />
    </div>
  );
}

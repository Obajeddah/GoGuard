import type { ReactNode } from "react";

import { Brand } from "@/components/brand";

/** Labelled form field; wrapping in <label> ties the text to the input for screen readers. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium leading-none">{label}</span>
        {children}
      </label>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="grid-lines pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-md">
        <Brand />
        <div className="mt-8 rounded-3xl border bg-card p-6 shadow-soft sm:p-8">{children}</div>
      </div>
    </div>
  );
}

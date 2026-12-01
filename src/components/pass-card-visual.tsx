import { ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";

export interface PassCardChild {
  name: string;
  class: string | null;
  branch: string | null;
  photoUrl: string | null;
}

export interface PassCardGuardian {
  name: string;
  relationship: string;
  photoUrl: string | null;
}

/**
 * The pass itself: the face of the person carrying it, the school name and one
 * code the gate, the bus and a pick-up can all read. A physical card belongs to
 * one registered guardian, so the guardian's face is what the gate checks.
 */
export function PassCardVisual({
  orgName,
  child,
  guardian,
  label = "Sample card",
  className,
}: {
  orgName: string | null;
  child: PassCardChild | null;
  guardian?: PassCardGuardian | null;
  label?: string;
  className?: string;
}) {
  // A stand-in code: a patterned square, never a scannable pass.
  const cells = Array.from({ length: 21 * 21 }, (_, i) => {
    const x = i % 21;
    const y = Math.floor(i / 21);
    const finder = (fx: number, fy: number) =>
      x >= fx && x < fx + 7 && y >= fy && y < fy + 7
        ? x === fx ||
          x === fx + 6 ||
          y === fy ||
          y === fy + 6 ||
          (x >= fx + 2 && x <= fx + 4 && y >= fy + 2 && y <= fy + 4)
        : null;
    const corner = finder(0, 0) ?? finder(14, 0) ?? finder(0, 14);
    if (corner !== null) return corner;
    return (x * 7 + y * 13 + x * y) % 5 < 2;
  });

  const face = guardian?.photoUrl ?? child?.photoUrl ?? null;
  const holder = guardian?.name ?? child?.name ?? "Your child";
  const subtitle = guardian
    ? [guardian.relationship, child?.branch].filter(Boolean).join(" · ")
    : (child?.class ?? "Class");
  const forLine = guardian
    ? `For ${child?.name ?? "your child"}${child?.class ? ` · ${child.class}` : ""}`
    : null;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-3xl bg-primary p-4 text-primary-foreground shadow-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary-foreground/70">
            GoGuard Pass
          </p>
          <p className="mt-0.5 truncate text-sm font-semibold">{orgName ?? "Your school"}</p>
        </div>
        {face ? (
          <img
            src={face}
            alt={holder}
            className="size-14 rounded-2xl border border-primary-foreground/30 object-cover"
          />
        ) : (
          <div className="flex size-14 items-center justify-center rounded-2xl border border-dashed border-primary-foreground/40 bg-primary-foreground/10">
            <ShieldCheck className="size-6 text-primary-foreground/70" />
          </div>
        )}
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold leading-tight">{holder}</p>
          <p className="truncate text-xs text-primary-foreground/80">{subtitle}</p>
          {forLine && (
            <p className="mt-0.5 truncate text-[11px] text-primary-foreground/80">{forLine}</p>
          )}
          <p className="mt-2 inline-flex rounded-full bg-primary-foreground/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
            {label}
          </p>
        </div>
        <div className="grid size-20 shrink-0 grid-cols-[repeat(21,1fr)] gap-0 rounded-lg bg-primary-foreground p-1.5">
          {cells.map((on, i) => (
            <span
              key={i}
              className={on ? "aspect-square bg-primary" : "aspect-square bg-transparent"}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

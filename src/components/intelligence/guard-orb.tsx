import { cn } from "@/lib/utils";

/**
 * Guard's intelligence orb. Layers of teal and amber light behind a glass
 * centre: calm at rest, breathing while Guard is thinking. All motion stops for
 * anyone who asked their device to reduce motion.
 */
export function GuardOrb({
  size = 40,
  active = false,
  className,
}: {
  size?: number;
  active?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "guard-orb relative inline-flex shrink-0 items-center justify-center",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <span className="guard-orb-halo absolute inset-0 rounded-full" />
      <span
        className={cn(
          "guard-orb-core absolute inset-[12%] rounded-full",
          active && "guard-orb-active",
        )}
      />
      <span className="guard-orb-glint absolute inset-[30%] rounded-full" />
    </span>
  );
}

/** The three dot "thinking" mark, replacing a fake typing sentence. */
export function GuardThinking({ label = "Guard is thinking" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <span className="guard-typing inline-flex items-end gap-1" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

import { cn } from "@/lib/utils";

/**
 * The GoGuard loading mark. Every wait in the app draws the same gate sign
 * instead of a grey circle, so a slow screen still looks like GoGuard.
 *
 * The arch draws itself, the bars rise one after another and a soft scan
 * line crosses the sign, in the current text colour.
 */
export function GoGuardLoader({
  className,
  label = "Loading",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <span role="status" aria-label={label} className={cn("inline-flex", className)}>
      <svg viewBox="0 0 32 32" className="size-full" aria-hidden focusable="false">
        <rect x="2" y="2" width="28" height="28" rx="8" className="fill-current opacity-10" />
        <path
          d="M9 24V12a7 7 0 0 1 14 0v12"
          className="goguard-loader-arch"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M13 24v-8"
          className="goguard-loader-bar"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M16 24v-9"
          className="goguard-loader-bar goguard-loader-bar-2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M19 24v-8"
          className="goguard-loader-bar goguard-loader-bar-3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x="4"
          y="4"
          width="24"
          height="1.6"
          rx="0.8"
          className="goguard-loader-scan fill-current opacity-50"
        />
      </svg>
    </span>
  );
}

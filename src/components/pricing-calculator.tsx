import { useMemo, useState } from "react";
import { ArrowRight, Bus, Building2, Calculator, Check, Users } from "lucide-react";

import { formatNaira } from "@/lib/billing";
import {
  DEFAULT_PRICING,
  planLabel,
  quoteSubscription,
  type BillingCycle,
  type PricingConfig,
  type PricingPlanId,
} from "@/lib/pricing-engine";
import { cn } from "@/lib/utils";

/**
 * The public price calculator. It never asks a visitor to work anything out:
 * pupils, buses, schools and termly billing go in, one recommended plan and a
 * full itemised price come out. All numbers come from the shared pricing engine.
 */
export function PricingCalculator({ config = DEFAULT_PRICING }: { config?: PricingConfig }) {
  const [pupils, setPupils] = useState(280);
  const [hasBuses, setHasBuses] = useState(true);
  const [buses, setBuses] = useState(3);
  const [multiSchool, setMultiSchool] = useState(false);
  const [schools, setSchools] = useState(2);
  const [cycle, setCycle] = useState<BillingCycle>("monthly");

  const plan: PricingPlanId = multiSchool ? "pro" : hasBuses ? "standard" : "basic";
  const activeBuses = hasBuses ? buses : 0;
  const activeSchools = multiSchool ? Math.max(2, schools) : 1;

  const quote = useMemo(
    () =>
      quoteSubscription(config, {
        plan,
        pupils,
        schools: activeSchools,
        buses: activeBuses,
        cycle,
      }),
    [config, plan, pupils, activeSchools, activeBuses, cycle],
  );

  const step = (value: number) => {
    if (value <= 50) return 5;
    if (value <= 500) return 25;
    return 50;
  };

  return (
    <section id="calculator" className="scroll-mt-20">
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-3xl border bg-card p-5 sm:p-7">
          <div className="flex items-center gap-2">
            <Calculator className="size-5 text-primary" aria-hidden />
            <h3 className="font-display text-lg font-bold">Find your school plan</h3>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose what your school runs today. Your price appears on the right.
          </p>

          <div className="mt-6 space-y-6">
            <div>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label
                  htmlFor="calc-pupils"
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <Users className="size-4 text-primary" aria-hidden /> Active pupils
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                    aria-label="Fewer pupils"
                    onClick={() => setPupils((n) => Math.max(10, n - step(n)))}
                  >
                    −
                  </button>
                  <input
                    id="calc-pupils"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={2000}
                    value={pupils}
                    onChange={(e) =>
                      setPupils(Math.max(1, Math.min(2000, Number(e.target.value) || 1)))
                    }
                    className="h-9 w-24 rounded-lg border bg-background px-2 text-center text-sm font-semibold"
                  />
                  <button
                    type="button"
                    className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                    aria-label="More pupils"
                    onClick={() => setPupils((n) => Math.min(2000, n + step(n)))}
                  >
                    +
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={10}
                max={1200}
                step={5}
                value={Math.min(1200, pupils)}
                onChange={(e) => setPupils(Number(e.target.value))}
                className="mt-3 w-full accent-[var(--primary)]"
                aria-label="Active pupils slider"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Only enrolled pupils count. Parents never count as pupils.
              </p>
            </div>

            <div className="rounded-2xl border p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Bus className="size-4 text-primary" aria-hidden /> My school runs buses
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasBuses}
                  onClick={() => setHasBuses((v) => !v)}
                  className={cn(
                    "relative h-7 w-12 rounded-full transition",
                    hasBuses ? "bg-primary" : "bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 size-5 rounded-full bg-card shadow transition-all",
                      hasBuses ? "left-6" : "left-1",
                    )}
                  />
                  <span className="sr-only">School buses</span>
                </button>
              </div>
              {hasBuses && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="calc-buses" className="text-sm text-muted-foreground">
                    Active school buses
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                      aria-label="Fewer buses"
                      onClick={() => setBuses((n) => Math.max(1, n - 1))}
                    >
                      −
                    </button>
                    <input
                      id="calc-buses"
                      type="number"
                      min={1}
                      max={50}
                      value={buses}
                      onChange={(e) =>
                        setBuses(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
                      }
                      className="h-9 w-16 rounded-lg border bg-background px-2 text-center text-sm font-semibold"
                    />
                    <button
                      type="button"
                      className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                      aria-label="More buses"
                      onClick={() => setBuses((n) => Math.min(50, n + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Building2 className="size-4 text-primary" aria-hidden /> I run more than one
                  school
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={multiSchool}
                  onClick={() => setMultiSchool((v) => !v)}
                  className={cn(
                    "relative h-7 w-12 rounded-full transition",
                    multiSchool ? "bg-primary" : "bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 size-5 rounded-full bg-card shadow transition-all",
                      multiSchool ? "left-6" : "left-1",
                    )}
                  />
                  <span className="sr-only">Multiple schools</span>
                </button>
              </div>
              {multiSchool && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="calc-schools" className="text-sm text-muted-foreground">
                    Schools on one bill
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                      aria-label="Fewer schools"
                      onClick={() => setSchools((n) => Math.max(2, n - 1))}
                    >
                      −
                    </button>
                    <input
                      id="calc-schools"
                      type="number"
                      min={2}
                      max={30}
                      value={schools}
                      onChange={(e) =>
                        setSchools(Math.max(2, Math.min(30, Number(e.target.value) || 2)))
                      }
                      className="h-9 w-16 rounded-lg border bg-background px-2 text-center text-sm font-semibold"
                    />
                    <button
                      type="button"
                      className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                      aria-label="More schools"
                      onClick={() => setSchools((n) => Math.min(30, n + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <p className="text-sm font-medium">How would you like to pay?</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(["monthly", "termly"] as BillingCycle[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setCycle(option)}
                    aria-pressed={cycle === option}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-sm font-medium transition",
                      cycle === option
                        ? "border-primary bg-primary/10 text-primary"
                        : "hover:bg-secondary",
                    )}
                  >
                    {option === "monthly" ? "Monthly" : `Termly (${config.termlyMonths} months)`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-3xl bg-gradient-ink p-5 text-ink-foreground sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-widest text-signal">
            Recommended for your school
          </p>
          <p className="mt-2 font-display text-2xl font-bold">{planLabel(plan)}</p>
          <p className="mt-1 text-sm text-ink-muted">
            {plan === "basic"
              ? "Digital administration without transport management."
              : plan === "standard"
                ? "Complete school management with transport safety."
                : "One bill for every school you run."}
          </p>

          <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-4xl font-extrabold">
              {formatNaira(cycle === "monthly" ? quote.monthlyNaira : quote.totalNaira)}
            </span>
            <span className="text-sm text-ink-muted">
              {cycle === "monthly" ? "per month" : `per term (${quote.billingMonths} months)`}
            </span>
          </p>
          {cycle === "termly" && quote.discountNaira > 0 && (
            <p className="mt-1 text-sm text-signal">
              You save {formatNaira(quote.discountNaira)} on the term.
            </p>
          )}

          <dl className="mt-5 space-y-2 text-sm">
            {quote.lines
              .filter((line) => line.amountNaira !== 0 || line.label === "Buses included")
              .map((line) => (
                <div key={line.label} className="flex justify-between gap-4">
                  <dt className="text-ink-muted">
                    {line.label}
                    {line.detail ? (
                      <span className="block text-xs opacity-80">{line.detail}</span>
                    ) : null}
                  </dt>
                  <dd className="font-medium">
                    {line.amountNaira === 0 ? "Included" : formatNaira(line.amountNaira)}
                  </dd>
                </div>
              ))}
          </dl>

          <div className="mt-5 flex justify-between gap-4 border-t border-ink-foreground/15 pt-3 text-base">
            <span className="font-semibold">
              {cycle === "monthly" ? "Total each month" : "Total each term"}
            </span>
            <span className="font-bold">
              {formatNaira(cycle === "monthly" ? quote.monthlyNaira : quote.totalNaira)}
            </span>
          </div>

          <ul className="mt-5 space-y-1.5 text-sm text-ink-muted">
            <li className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
              Covers up to {quote.includedPupilCapacity.toLocaleString("en-NG")} pupils
            </li>
            {plan !== "basic" && (
              <li className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
                {quote.includedBuses} {quote.includedBuses === 1 ? "bus" : "buses"} included
                {quote.extraBuses > 0
                  ? `, plus ${quote.extraBuses} extra at ${formatNaira(config.extraBusNaira)} each`
                  : ""}
              </li>
            )}
            {quote.extraSchools > 0 && (
              <li className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
                {quote.extraSchools} extra {quote.extraSchools === 1 ? "school" : "schools"} at{" "}
                {formatNaira(config.extraSchoolNaira)} each
              </li>
            )}
            {quote.needsCustomQuote && (
              <li className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
                Above 1,000 pupils we prepare a tailored quote for you
              </li>
            )}
          </ul>

          <a
            href="#choose"
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-signal px-4 py-3 text-sm font-semibold text-signal-foreground transition hover:opacity-90"
          >
            Start with {planLabel(plan)} <ArrowRight className="size-4" aria-hidden />
          </a>
          <p className="mt-3 text-xs text-ink-muted">
            This estimate uses the same price table as checkout. Nothing is charged here.
          </p>
        </div>
      </div>
    </section>
  );
}

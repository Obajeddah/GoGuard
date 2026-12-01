import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  BadgeCheck,
  Bus,
  Building2,
  Calculator,
  Check,
  Loader2,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { useMe } from "@/hooks/use-me";
import { getMyFleet } from "@/lib/finance.functions";
import { startCheckout } from "@/lib/payment.functions";
import { formatNaira } from "@/lib/billing";
import {
  DEFAULT_PRICING,
  entryPriceNaira,
  planLabel,
  quoteSubscription,
  type BillingCycle,
  type PricingConfig,
  type PricingPlanId,
} from "@/lib/pricing-engine";
import { cn } from "@/lib/utils";

/** Every pupil control shares one range, so the slider handle always sits
 * where the number and the price say it should. */
const PUPIL_MIN = 100;
const PUPIL_MAX = 2000;
const PUPIL_STEP = 5;

function clampPupils(value: number): number {
  if (!Number.isFinite(value)) return PUPIL_MIN;
  return Math.max(PUPIL_MIN, Math.min(PUPIL_MAX, Math.trunc(value)));
}

/** Reads a number carried on a pricing link, falling back when it is absent. */
function linkNumber(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

/**
 * The public price calculator. It never asks a visitor to work anything out:
 * pupils, buses, schools and termly billing go in, one recommended plan and a
 * full itemised price come out. All numbers come from the shared pricing engine.
 */
export function PricingCalculator({ config = DEFAULT_PRICING }: { config?: PricingConfig }) {
  // A school sent here by the login or signup prompt finds its own estimate
  // again, so the payment it makes on return is for the plan it chose.
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const [pupils, setPupils] = useState(() => clampPupils(linkNumber(search["pupils"], 280)));
  const [hasBuses, setHasBuses] = useState(() => linkNumber(search["buses"], 3) > 0);
  const [buses, setBuses] = useState(() =>
    Math.max(1, Math.min(50, linkNumber(search["buses"], 3))),
  );
  const [multiSchool, setMultiSchool] = useState(() => linkNumber(search["schools"], 1) >= 2);
  const [schools, setSchools] = useState(() =>
    Math.max(2, Math.min(30, linkNumber(search["schools"], 2))),
  );
  // Pupils in each extra school, so a bigger branch is priced on its own band.
  const [branchPupils, setBranchPupils] = useState<number[]>(() => {
    const raw = typeof search["branchPupils"] === "string" ? search["branchPupils"].split(",") : [];
    const parsed = raw.map((count) => clampPupils(Number(count) || PUPIL_MIN));
    return parsed.length ? parsed : [100];
  });
  const [cycle, setCycle] = useState<BillingCycle>(() =>
    search["cycle"] === "termly" ? "termly" : "monthly",
  );
  const [paying, setPaying] = useState(false);
  // A school that is already signed in pays from here: the pricing page never
  // treats a returning school as a new visitor without a record.
  const { data: me } = useMe();
  const pay = useServerFn(startCheckout);
  const fleetFn = useServerFn(getMyFleet);
  // Signing in removes the invite to sign in or register. Paying, though, is
  // only for the main school account: a branch is part of its bill.
  const signedIn = !!me;
  const canPay = !!me?.isAdmin && !me.branchId;
  const branchAdmin = !!me?.isAdmin && !!me.branchId;

  // A school already on GoGuard is priced on what it actually runs: the schools
  // it added and the pupils on each of them, as its dashboard shows. The form
  // opens with those numbers, so nothing has to be typed to see the real bill.
  const fleet = useQuery({
    queryKey: ["my-fleet"],
    queryFn: () => fleetFn(),
    enabled: !!me?.isAdmin,
    staleTime: 60_000,
  });
  const school = fleet.data && fleet.data.ok ? fleet.data.data : null;
  const prefillDone = useRef(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    // Once only, and never over numbers the visitor has already changed.
    if (touched || prefillDone.current || !school) return;
    prefillDone.current = true;
    const schoolCount = Math.max(1, school.branches);
    setMultiSchool(schoolCount >= 2);
    setSchools(Math.max(2, schoolCount));
    setPupils(clampPupils(school.mainPupils || school.pupils || PUPIL_MIN));
    setBranchPupils(
      Array.from({ length: Math.max(1, schoolCount - 1) }, (_, index) =>
        clampPupils(school.branchPupils[index] ?? PUPIL_MIN),
      ),
    );
    if (school.buses > 0) {
      setHasBuses(true);
      setBuses(Math.max(1, Math.min(50, school.buses)));
    } else {
      setHasBuses(false);
    }
  }, [school, touched]);

  const plan: PricingPlanId = multiSchool ? "pro" : hasBuses ? "standard" : "basic";
  const activeBuses = hasBuses ? buses : 0;
  const activeSchools = multiSchool ? Math.max(2, schools) : 1;
  // Pro with the bus switch off is Pro No-Bus: each school pays its own 8,500
  // base and no account on the plan gets fleet tools.
  const noBuses = multiSchool && !hasBuses;
  const noBusSchoolNaira = entryPriceNaira(config, "pro");

  const quote = useMemo(() => {
    const extraPupils = Array.from(
      { length: Math.max(0, activeSchools - 1) },
      (_, index) => branchPupils[index] ?? 100,
    );
    return quoteSubscription(config, {
      plan,
      pupils: pupils + extraPupils.reduce((sum, count) => sum + count, 0),
      mainPupils: pupils,
      branchPupils: extraPupils,
      schools: activeSchools,
      buses: activeBuses,
      noBuses,
      cycle,
    });
  }, [config, plan, pupils, activeSchools, activeBuses, branchPupils, cycle, noBuses]);

  // The exact estimate the visitor is looking at, carried through login and
  // signup and back to the calculator.
  const returnTo = useMemo(() => {
    const params = new URLSearchParams();
    params.set("pupils", String(pupils));
    params.set("buses", String(hasBuses ? buses : 0));
    if (multiSchool) {
      params.set("schools", String(Math.max(2, schools)));
      params.set(
        "branchPupils",
        Array.from(
          { length: Math.max(1, schools - 1) },
          (_, index) => branchPupils[index] ?? 100,
        ).join(","),
      );
    }
    params.set("cycle", cycle);
    return `/pricing?${params.toString()}#calculator`;
  }, [pupils, hasBuses, buses, multiSchool, schools, branchPupils, cycle]);

  const checkout = async () => {
    setPaying(true);
    try {
      const result = await pay({ data: { plan, cycle, pupils: quote.pupils, noBuses } });
      if ("url" in result) {
        window.location.href = result.url;
        return;
      }
      toast.error(result.error);
    } catch {
      toast.error("Couldn't start the payment. Please try again.");
    } finally {
      setPaying(false);
    }
  };

  const step = (value: number) => {
    if (value <= 50) return 5;
    if (value <= 500) return 25;
    return 50;
  };

  return (
    <section id="calculator" className="scroll-mt-20">
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div
          className="rounded-3xl border bg-card p-5 sm:p-7"
          onInputCapture={() => setTouched(true)}
          onClickCapture={() => setTouched(true)}
        >
          <div className="flex items-center gap-2">
            <Calculator className="size-5 text-primary" aria-hidden />
            <h3 className="font-display text-lg font-bold">Find your school plan</h3>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose what your school runs today. Your price appears on the right.
          </p>
          {school && (
            <p className="mt-3 rounded-xl bg-secondary/60 p-3 text-xs text-muted-foreground">
              Filled in from your dashboard: {school.branches}{" "}
              {school.branches === 1 ? "school" : "schools"}, {school.pupils} active{" "}
              {school.pupils === 1 ? "pupil" : "pupils"}
              {school.buses > 0
                ? ` and ${school.buses} ${school.buses === 1 ? "bus" : "buses"}`
                : " and no buses"}
              . Change anything below and the price follows.
            </p>
          )}

          <div className="mt-6 space-y-6">
            <div>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label
                  htmlFor="calc-pupils"
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <Users className="size-4 text-primary" aria-hidden />{" "}
                  {multiSchool ? "Pupils at your main school" : "Active pupils"}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                    aria-label="Fewer pupils"
                    onClick={() => setPupils((n) => clampPupils(n - step(n)))}
                  >
                    −
                  </button>
                  <input
                    id="calc-pupils"
                    type="number"
                    inputMode="numeric"
                    min={PUPIL_MIN}
                    max={PUPIL_MAX}
                    step={PUPIL_STEP}
                    value={pupils}
                    onChange={(e) =>
                      setPupils(Math.max(1, Math.min(PUPIL_MAX, Number(e.target.value) || 1)))
                    }
                    onBlur={() => setPupils(clampPupils)}
                    className="h-9 w-24 rounded-lg border bg-background px-2 text-center text-sm font-semibold"
                  />
                  <button
                    type="button"
                    className="size-9 rounded-lg border text-lg leading-none hover:bg-secondary"
                    aria-label="More pupils"
                    onClick={() => setPupils((n) => clampPupils(n + step(n)))}
                  >
                    +
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={PUPIL_MIN}
                max={PUPIL_MAX}
                step={PUPIL_STEP}
                value={pupils}
                onChange={(e) => setPupils(Number(e.target.value))}
                className="mt-3 w-full accent-[var(--primary)]"
                aria-label="Active pupils slider"
              />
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
              {multiSchool && (
                <p className="mt-3 rounded-xl bg-secondary/60 p-3 text-xs text-muted-foreground">
                  {noBuses
                    ? `No buses: Pro No-Bus charges ${formatNaira(noBusSchoolNaira)} for each school's first 100 pupils, so ${activeSchools} schools are ${formatNaira(quote.monthlyNaira)} a month. No fleet tools are included and no bus is charged. Switch buses on for full Pro.`
                    : `With buses, each school brings its own: ${formatNaira(config.extraSchoolNaira)} for the second school's first 100 pupils with ${config.extraSchoolBuses} buses, and ${formatNaira(config.extraBranchNaira)} for each school after that with ${config.extraBranchBuses}.`}
                </p>
              )}
            </div>

            {multiSchool && (
              <div className="space-y-2 rounded-2xl border p-4">
                <p className="text-sm font-medium">Pupils in each extra school</p>
                {Array.from({ length: Math.max(1, schools - 1) }, (_, index) => (
                  <div key={index} className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`calc-branch-${index}`}
                      className="text-sm text-muted-foreground"
                    >
                      {school?.branchNames[index] ?? `School ${index + 2}`}
                    </label>
                    <input
                      id={`calc-branch-${index}`}
                      type="number"
                      inputMode="numeric"
                      min={PUPIL_MIN}
                      max={PUPIL_MAX}
                      step={PUPIL_STEP}
                      value={branchPupils[index] ?? PUPIL_MIN}
                      onBlur={() =>
                        setBranchPupils((current) => {
                          const next = [...current];
                          next[index] = clampPupils(next[index] ?? PUPIL_MIN);
                          return next;
                        })
                      }
                      onChange={(e) => {
                        const value = Math.max(1, Math.min(PUPIL_MAX, Number(e.target.value) || 1));
                        setBranchPupils((current) => {
                          const next = Array.from(
                            { length: Math.max(current.length, index + 1) },
                            (_, i) => current[i] ?? PUPIL_MIN,
                          );
                          next[index] = value;
                          return next;
                        });
                      }}
                      className="h-9 w-24 rounded-lg border bg-background px-2 text-center text-sm font-semibold"
                    />
                  </div>
                ))}
              </div>
            )}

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
          <p className="mt-2 flex flex-wrap items-center gap-2 font-display text-2xl font-bold">
            {quote.planName}
            {quote.noBuses && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-400/15 px-2.5 py-1 text-xs font-semibold text-sky-300">
                <BadgeCheck className="size-4" aria-hidden /> Pro No-Bus
              </span>
            )}
          </p>
          {quote.noBuses && (
            <p className="mt-2 text-xs font-semibold text-sky-300">
              You're subscribing for Pro No-Bus: no fleet tools, no bus charge.
            </p>
          )}
          <p className="mt-1 text-sm text-ink-muted">
            {plan === "basic"
              ? "Digital administration without transport management."
              : plan === "standard"
                ? "Complete school management with transport safety."
                : quote.noBuses
                  ? "One bill for every school you run, without school transport."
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
            {quote.noBuses && (
              <li className="flex gap-2">
                <BadgeCheck className="mt-0.5 size-4 shrink-0 text-sky-300" aria-hidden />
                No fleet tools: Pro No-Bus covers school administration only
              </li>
            )}
            {plan !== "basic" && !quote.noBuses && (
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
                {quote.extraSchools} extra {quote.extraSchools === 1 ? "school" : "schools"},
                each with its own 100-pupil base and its own buses
              </li>
            )}
            {quote.needsCustomQuote && (
              <li className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
                Above 1,000 pupils we prepare a tailored quote for you
              </li>
            )}
          </ul>

          {canPay ? (
            <button
              type="button"
              onClick={() => void checkout()}
              disabled={paying}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-signal px-4 py-3 text-sm font-semibold text-signal-foreground transition hover:opacity-90 disabled:opacity-70"
            >
              {paying && <Loader2 className="size-4 animate-spin" aria-hidden />} Pay for{" "}
              {planLabel(plan)} <ArrowRight className="size-4" aria-hidden />
            </button>
          ) : signedIn ? (
            <div className="mt-6 rounded-2xl border border-ink-foreground/25 bg-ink-foreground/10 p-4 text-sm">
              <p className="font-semibold">
                {branchAdmin
                  ? "You're signed in as a branch administrator"
                  : "Only a school administrator can pay"}
              </p>
              <p className="mt-1 text-ink-muted">
                {branchAdmin
                  ? `Payment for ${planLabel(plan)} is recorded against the whole school, so it has to come from the main account. Ask your main administrator to pay, and they can use this same estimate. Your branch keeps working either way.`
                  : "Payment is recorded against the whole school, so it has to come from a school administrator's account. Ask them to sign in and pay from here."}
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-2">
              <Link
                to="/auth"
                search={{ redirect: returnTo }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-signal px-4 py-3 text-sm font-semibold text-signal-foreground transition hover:opacity-90"
              >
                Log in to pay <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link
                to="/signup"
                search={{ redirect: returnTo }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-ink-foreground/25 px-4 py-3 text-sm font-semibold text-ink-foreground transition hover:bg-ink-foreground/10"
              >
                Create an account
              </Link>
            </div>
          )}
          <p className="mt-3 text-xs text-ink-muted">
            {canPay
              ? `Signed in as ${me?.org?.name ?? "your school"}, so this pays for that school and its features turn on as soon as payment clears.`
              : signedIn
                ? "No card or transfer is collected here for your account. Nothing on this page changed anything on your school."
                : "Payment is tied to your school's account, so log in or register first. We bring you straight back here with this estimate, and every school gets one free month before the first payment."}
          </p>
        </div>
      </div>
    </section>
  );
}

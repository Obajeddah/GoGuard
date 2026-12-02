import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Referral } from "@/components/referral";
import { cn } from "@/lib/utils";
import { billingState, formatNaira, normalisePlan, PLANS } from "@/lib/billing";
import { getMySubscription, getPublishedPricing, type MySubscription } from "@/lib/finance.functions";
import { startCheckout } from "@/lib/payment.functions";
import { DEFAULT_PRICING, pupilBandSentence, quoteSubscription } from "@/lib/pricing-engine";

interface PaymentRow {
  id: string;
  plan: string;
  amount_kobo: number;
  status: string;
  created_at: string;
  reference: string;
  branch_count: number | null;
}

/** A limit bar: how much of something the school has used, of what it pays for. */
function Meter({
  label,
  used,
  total,
  note,
}: {
  label: string;
  used: number;
  total: number | null;
  note?: string | undefined;
}) {
  const pct = total && total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const full = total !== null && used >= total;
  return (
    <div className="rounded-2xl border p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm text-muted-foreground">
          {used.toLocaleString("en-NG")}
          {total !== null ? ` of ${total.toLocaleString("en-NG")}` : " · no limit"}
        </p>
      </div>
      {total !== null && (
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div
            className={cn(
              "h-full rounded-full",
              full ? "bg-destructive" : pct >= 80 ? "bg-signal" : "bg-checkin",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/**
 * Plan usage and payments in one place: what the school is on, what it is using,
 * what growth would cost, and every payment on record.
 *
 * The plan cards are deliberately gone. A school that wants to change plan goes
 * to the pricing calculator, so there is one place to compare plans and one
 * place that works out a price.
 */
export function UsageAndPayments() {
  const { data: me } = useMe();
  const org = me!.org!;
  const state = billingState(org);
  const fetchSub = useServerFn(getMySubscription);
  const sub = useQuery({
    queryKey: ["my-subscription", org.id],
    queryFn: () => fetchSub(),
  });
  const data = sub.data?.ok ? sub.data.data : null;

  const payments = useQuery({
    queryKey: ["my-payments", org.id],
    queryFn: async (): Promise<PaymentRow[]> => {
      const { data: rows, error } = await supabase
        .from("payments")
        .select("id, plan, amount_kobo, status, created_at, reference, branch_count")
        .eq("org_id", org.id)
        .order("created_at", { ascending: false })
        .limit(12);
      if (error) throw new Error("Couldn't load your payments.");
      return (rows ?? []) as PaymentRow[];
    },
  });

  const plan = PLANS[state.effectivePlan];
  const summary =
    state.comped
      ? `${plan.label}, complimentary, paid for by GoGuard with no expiry.`
      : state.status === "active"
        ? `${plan.label}, paid until ${format(new Date(org.paid_until!), "d MMMM yyyy")}.`
        : state.status === "trial"
          ? `Your free month runs until ${format(new Date(org.trial_ends_at), "d MMMM yyyy")} (${state.daysLeft} ${state.daysLeft === 1 ? "day" : "days"} left). Pay any time to choose a plan and keep everything.`
          : "Your plan isn't running. The gate keeps scanning; parent emails, buses and extra schools are paused.";

  const describe = (row: PaymentRow) => {
    if (row.reference.startsWith("gb_")) {
      const n = Math.max(1, row.branch_count ?? 1);
      return `${n} extra ${n === 1 ? "bus" : "buses"}`;
    }
    return `${PLANS[normalisePlan(row.plan)].label} plan`;
  };
  const statusLabel = (status: string) =>
    status === "success" ? "Paid" : status === "pending" ? "Waiting" : "Not completed";

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Usage and payments</h2>
        <p className="text-sm text-muted-foreground">
          Your plan, what your school is using, what growth would cost, and every payment on record.
        </p>
      </div>

      <Referral compact />

      <div className="rounded-3xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-display text-lg font-bold">{plan.label}</p>
            <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
            {data && data.extraBuses > 0 && (
              <p className="mt-1 text-sm text-muted-foreground">
                {data.extraBuses} bought {data.extraBuses === 1 ? "bus" : "buses"} are part of your
                allowance.
              </p>
            )}
            {state.status !== "active" && !state.comped && (
              <Button asChild variant="signal" size="sm" className="mt-2">
                <Link to="/pricing" hash="calculator">
                  Choose a plan and pay
                </Link>
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/fleet">Open Fleet</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/pricing" hash="calculator">
                Plans and prices <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {sub.isLoading && <GoGuardLoader className="size-5 text-muted-foreground" />}
      {sub.data && !sub.data.ok && (
        <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
          {sub.data.error}
        </p>
      )}
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Meter
            label="Pupils"
            used={data.pupils}
            total={data.capacity}
            note="Withdrawn and graduated pupils are not counted"
          />
          <Meter
            label="Schools"
            used={data.branches}
            total={plan.maxCampuses}
            note={plan.maxCampuses === null ? "Pro covers as many schools as you run" : undefined}
          />
          <Meter
            label="Buses"
            used={data.buses}
            total={data.busAllowance}
            note={
              data.busAllowance === 0
                ? `${plan.label} doesn't include buses`
                : data.extraBuses > 0
                  ? `Includes ${data.extraBuses} you bought from Fleet`
                  : "Buy more from Fleet when you need another bus"
            }
          />
        </div>
      )}

      {data && !state.comped && <Growth data={data} />}

      <div className="rounded-3xl border bg-card p-5">
        <h3 className="font-display text-lg font-bold">Payments</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          The last 12 payments for this school, newest first.
        </p>
        {payments.isLoading && (
          <GoGuardLoader className="mt-3 size-5 text-muted-foreground" />
        )}
        {payments.isError && (
          <p className="mt-3 text-sm text-destructive">
            {payments.error instanceof Error ? payments.error.message : "Couldn't load payments."}
          </p>
        )}
        {payments.data?.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No payments yet.</p>
        )}
        {payments.data && payments.data.length > 0 && (
          <ul className="mt-3 max-h-72 divide-y overflow-y-auto pr-1">
            {payments.data.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{describe(row)}</p>
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(row.created_at), "d MMM yyyy, HH:mm")}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold">{formatNaira(row.amount_kobo / 100)}</p>
                  <p
                    className={cn(
                      "text-xs",
                      row.status === "success"
                        ? "text-checkin"
                        : row.status === "pending"
                          ? "text-signal"
                          : "text-muted-foreground",
                    )}
                  >
                    {statusLabel(row.status)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * The growth calculator. It starts on the exact number of pupils the school has
 * registered, and sliding to a bigger school shows what that count costs.
 * Moving up asks one question: pay the new price now, or let the next renewal
 * carry it. Every figure comes from the same live price table the checkout uses.
 */
function Growth({ data }: { data: MySubscription }) {
  const fetchPricing = useServerFn(getPublishedPricing);
  const pricing = useQuery({
    queryKey: ["published-pricing"],
    queryFn: () => fetchPricing(),
  });
  const config = pricing.data?.config ?? DEFAULT_PRICING;

  const [target, setTarget] = useState<number | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [scheduled, setScheduled] = useState(false);

  // A new registration count resets the calculator to the real figure.
  useEffect(() => {
    setTarget(null);
    setReviewing(false);
    setScheduled(false);
  }, [data.pupils]);

  const cycle = data.cycle;
  const pupils = Math.max(1, target ?? data.pupils);
  const top = Math.max(1000, data.pupils);

  const priced = (count: number) =>
    quoteSubscription(config, {
      plan: data.plan,
      pupils: count,
      schools: Math.max(1, data.branches),
      buses: data.buses,
      cycle,
    });
  const now = priced(data.pupils);
  const next = priced(pupils);
  const delta = next.monthlyNaira - now.monthlyNaira;
  const bigger = pupils > data.pupils;
  const canAct = bigger && delta > 0 && !next.needsCustomQuote;

  const pay = useMutation({
    mutationFn: () => startCheckout({ data: { plan: data.plan, cycle, pupils } }),
    onSuccess: (res) => {
      if ("url" in res) {
        window.location.href = res.url;
        return;
      }
      toast.error(res.error);
    },
    onError: () => toast.error("Couldn't start the payment. Please try again."),
  });

  const nextBill = data.nextBillingDate
    ? format(new Date(data.nextBillingDate), "d MMMM yyyy")
    : null;
  const perCycle = cycle === "monthly" ? "" : ` (${next.billingMonths} months)`;

  return (
    <div className="rounded-3xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold">Plan for a bigger school</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Your price follows the number of pupils you register. After the first 100 every pupil
            is charged by band: {pupilBandSentence(config)}. Move the count to see what that school
            costs.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">
          {data.pupils.toLocaleString("en-NG")} registered
        </span>
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor="growth-pupils" className="text-sm font-medium">
            Pupils you expect
          </label>
          <Input
            id="growth-pupils"
            type="number"
            inputMode="numeric"
            min={1}
            max={top}
            value={pupils}
            onChange={(e) => {
              setTarget(Math.max(1, Math.min(top, Number(e.target.value) || 1)));
              setReviewing(false);
              setScheduled(false);
            }}
            className="h-9 w-24 text-center"
          />
        </div>
        <input
          type="range"
          min={1}
          max={top}
          step={5}
          value={pupils}
          onChange={(e) => {
            setTarget(Number(e.target.value));
            setReviewing(false);
            setScheduled(false);
          }}
          className="mt-3 w-full accent-[var(--primary)]"
          aria-label="Pupils you expect"
        />
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>1</span>
          <span>{top.toLocaleString("en-NG")}</span>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-muted/50 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Pupils you pay for</p>
          <p className="mt-1 font-semibold">{Math.max(100, pupils).toLocaleString("en-NG")}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {next.freePupilSlots > 0
              ? `Plus ${next.freePupilSlots} free pupil slots on top of those.`
              : "Billing starts at 100 pupils."}
          </p>
        </div>
        <div className="rounded-2xl bg-muted/50 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Monthly price</p>
          <p className="mt-1 font-semibold">{formatNaira(next.monthlyNaira)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {delta > 0
              ? `${formatNaira(delta)} more than your ${formatNaira(now.monthlyNaira)} a month today.`
              : bigger
                ? "No extra charge: the bill already covers this many pupils."
                : `Your current price is ${formatNaira(now.monthlyNaira)} a month.`}
          </p>
        </div>
      </div>

      {next.needsCustomQuote && (
        <p className="mt-3 rounded-xl bg-signal/15 p-3 text-sm">
          Above 1,000 pupils we prepare a tailored price. Email admin@goguard.ng and we will work it
          out with you.
        </p>
      )}

      {canAct && !reviewing && !scheduled && (
        <Button className="mt-4" variant="signal" onClick={() => setReviewing(true)}>
          Review this change
        </Button>
      )}

      {canAct && reviewing && (
        <div className="mt-4 space-y-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
          <p className="text-sm font-medium">
            {pupils.toLocaleString("en-NG")} pupils is {formatNaira(next.monthlyNaira)} a month
            {perCycle}, {formatNaira(delta)} more than today.
          </p>
          <p className="text-sm text-muted-foreground">
            Pay now to cover the next month at this size, or leave it and your next renewal will be
            charged at this band. Nothing is charged until you choose.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="signal"
              disabled={pay.isPending}
              onClick={() => pay.mutate()}
            >
              {pay.isPending && <GoGuardLoader />} Pay{" "}
              {formatNaira(next.totalNaira)} now
            </Button>
            <Button
              variant="outline"
              disabled={pay.isPending}
              onClick={() => {
                setScheduled(true);
                setReviewing(false);
                toast.success("Left for your next renewal. Nothing was charged now.");
              }}
            >
              Charge at next renewal
            </Button>
            <Button variant="ghost" onClick={() => setReviewing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {canAct && scheduled && (
        <p className="mt-4 rounded-2xl border border-dashed p-4 text-sm">
          Nothing was charged today. {nextBill ? `Your next renewal is ${nextBill}` : "At your next renewal"}
          , and it will be {formatNaira(next.monthlyNaira)} a month because you have {pupils}{" "}
          pupils. If you register more pupils before then, the bill follows the new count instead.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              setScheduled(false);
              setReviewing(true);
            }}
          >
            Pay now instead
          </button>
        </p>
      )}

      <p className="mt-4 text-xs text-muted-foreground">
        Billing starts at 100 pupils, so a smaller school pays the 100-pupil price. Above that,
        every pupil is charged by band: {pupilBandSentence(config)}. The same price table prices
        your checkout, so what you see here is what you pay.
      </p>
    </div>
  );
}

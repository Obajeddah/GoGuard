import { GoGuardLoader } from "@/components/goguard-loader";
import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Archive,
  Building2,
  Bus,
  CircleDollarSign,
  Download,
  Plus,
  Receipt,
  Save,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";

import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { formatNaira } from "@/lib/billing";
import { EXPORT_KINDS, type ExportKind } from "@/lib/finance.functions";
import {
  archiveExpense,
  captureSnapshots,
  exportFinance,
  getFinanceOverview,
  getPricingAdmin,
  getSchoolFinance,
  listExpenses,
  overrideSchoolPlan,
  recordUsage,
  saveExpense,
  savePricing,
  saveSchoolSubscription,
  type SchoolFinance,
} from "@/lib/finance.functions";
import { monthLabel, monthStart, type PricingConfig } from "@/lib/pricing-engine";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/finance")({
  head: () => ({
    meta: [
      { title: "Finance · GoGuard" },
      {
        name: "description",
        content:
          "GoGuard financial intelligence: revenue, costs, school profitability and pricing.",
      },
      { property: "og:title", content: "Finance · GoGuard" },
      { property: "og:description", content: "GoGuard financial intelligence." },
    ],
  }),
  component: FinancePage,
});

const tabs = ["Overview", "Schools", "Expenses", "Pricing"] as const;

function FinancePage() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const [month, setMonth] = useState(monthStart(new Date()));

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <Brand to="/dashboard" />
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-primary">
              Finance
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/dashboard">Back to app</Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {me && !me.isSuperAdmin ? (
          <div className="mx-auto max-w-md rounded-3xl border p-8 text-center">
            <ShieldAlert className="mx-auto size-10 text-destructive" aria-hidden />
            <h1 className="mt-4 text-2xl font-bold">Finance access required</h1>
            <p className="mt-2 text-muted-foreground">
              This section is for GoGuard finance administrators only.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold">Financial intelligence</h1>
                <p className="text-sm text-muted-foreground">
                  Every figure is calculated from recorded pupils, buses, payments, usage and
                  expenses. Nothing is estimated unless you enter the rate or the cost.
                </p>
              </div>
              <label className="text-sm">
                <span className="mr-2 text-muted-foreground">Month</span>
                <input
                  type="month"
                  value={month.slice(0, 7)}
                  onChange={(e) => setMonth(monthStart(`${e.target.value}-01`))}
                  className="h-9 rounded-lg border bg-background px-2"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-b pb-3">
              {tabs.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTab(item)}
                  className={cn(
                    "rounded-full px-4 py-1.5 text-sm font-medium",
                    tab === item
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {item}
                </button>
              ))}
            </div>

            <div className="mt-6">
              {tab === "Overview" && <Overview month={month} />}
              {tab === "Schools" && <Schools month={month} />}
              {tab === "Expenses" && <Expenses />}
              {tab === "Pricing" && <PricingAdmin />}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/* ------------------------------- Overview ------------------------------ */

function Overview({ month }: { month: string }) {
  const fetchOverview = useServerFn(getFinanceOverview);
  const freeze = useServerFn(captureSnapshots);
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["finance-overview", month],
    queryFn: () => fetchOverview({ data: { month } }),
  });

  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorBox text="Could not load the overview." />;
  if (!q.data.ok) return <ErrorBox text={q.data.error} />;
  const data = q.data.data;
  const cards = data.cards;

  const card = (label: string, value: string, hint?: string) => (
    <div key={label} className="rounded-2xl border bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {card("Subscribed schools", String(cards.schools))}
        {card("Active pupils", cards.pupils.toLocaleString("en-NG"))}
        {card("Active buses", String(cards.buses))}
        {card("Monthly recurring revenue", formatNaira(cards.mrrNaira))}
        {card("Collected this month", formatNaira(cards.collectedNaira))}
        {card("Outstanding", formatNaira(cards.outstandingNaira))}
        {card("Operating expenses", formatNaira(cards.expensesNaira))}
        {card(
          "Operating contribution",
          formatNaira(cards.contributionNaira),
          "Revenue less direct costs",
        )}
        {card("Operating margin", `${cards.operatingMargin}%`)}
        {card("Average revenue per school", formatNaira(cards.avgRevenuePerSchoolNaira))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            const res = await freeze({ data: { month } });
            if (res.ok) {
              toast.success(`Froze ${res.data.saved} school figures for ${monthLabel(month)}.`);
              void queryClient.invalidateQueries({ queryKey: ["finance-overview"] });
            } else toast.error(res.error);
          }}
        >
          <Save /> Freeze this month's figures
        </Button>
        <ExportButton month={month} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Revenue, expenses and contribution" icon={TrendingUp}>
          <div className="space-y-3">
            {data.trends.map((row) => {
              const max = Math.max(
                1,
                ...data.trends.map((t) => Math.max(t.collectedNaira, t.expensesNaira)),
              );
              return (
                <div key={row.month}>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{monthLabel(row.month)}</span>
                    <span>
                      {formatNaira(row.collectedNaira)} in · {formatNaira(row.expensesNaira)} out
                    </span>
                  </div>
                  <div className="mt-1 flex gap-1">
                    <div
                      className="h-2 rounded-full bg-primary"
                      style={{ width: `${(row.collectedNaira / max) * 100}%` }}
                      title="Collected"
                    />
                    <div
                      className="h-2 rounded-full bg-signal"
                      style={{ width: `${(row.expensesNaira / max) * 100}%` }}
                      title="Expenses"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title="Subscription mix" icon={Building2}>
          <div className="space-y-2 text-sm">
            {data.planMix.map((row) => (
              <div key={row.plan} className="flex items-center justify-between gap-3">
                <span>
                  {row.label} · {row.schools} {row.schools === 1 ? "school" : "schools"}
                </span>
                <span className="font-semibold">{formatNaira(row.revenueNaira)}/mo</span>
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-3 text-sm">
            <div>
              <p className="text-xs uppercase text-muted-foreground">Pupil growth</p>
              {data.pupilGrowth.map((row) => (
                <p key={row.month} className="flex justify-between">
                  <span className="text-muted-foreground">{monthLabel(row.month)}</span>
                  <span>{row.pupils}</span>
                </p>
              ))}
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Bus growth</p>
              {data.busGrowth.map((row) => (
                <p key={row.month} className="flex justify-between">
                  <span className="text-muted-foreground">{monthLabel(row.month)}</span>
                  <span>{row.buses}</span>
                </p>
              ))}
            </div>
          </div>
          {data.pupilGrowth.every((row) => row.pupils === 0) && (
            <p className="mt-3 text-xs text-muted-foreground">
              Freeze a month to start the growth history.
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}

function ExportButton({ month }: { month: string }) {
  const run = useServerFn(exportFinance);
  const [kind, setKind] = useState<ExportKind>("revenue");

  return (
    <div className="flex items-center gap-2">
      <select
        value={kind}
        onChange={(e) => setKind(e.target.value as ExportKind)}
        className="h-9 rounded-lg border bg-background px-2 text-sm"
        aria-label="Report to export"
      >
        {EXPORT_KINDS.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <Button
        variant="outline"
        size="sm"
        onClick={async () => {
          const res = await run({ data: { kind, month } });
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          const url = URL.createObjectURL(new Blob([res.data.csv], { type: "text/csv" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = res.data.filename;
          link.click();
          URL.revokeObjectURL(url);
          toast.success(`${res.data.rows} rows exported.`);
        }}
      >
        <Download /> Export CSV
      </Button>
    </div>
  );
}

/* -------------------------------- Schools ------------------------------ */

function Schools({ month }: { month: string }) {
  const fetchOverview = useServerFn(getFinanceOverview);
  const q = useQuery({
    queryKey: ["finance-overview", month],
    queryFn: () => fetchOverview({ data: { month } }),
  });
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState("all");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<SchoolFinance | null>(null);

  if (q.isLoading) return <Loading />;
  if (!q.data?.ok) return <ErrorBox text={q.data ? q.data.error : "Could not load schools."} />;

  const rows = q.data.data.schools.filter(
    (row) =>
      (plan === "all" || row.plan === plan) &&
      (status === "all" || row.paymentStatus === status) &&
      row.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search school"
          className="h-9 w-56 rounded-lg border bg-background px-3 text-sm"
        />
        <select
          value={plan}
          onChange={(e) => setPlan(e.target.value)}
          className="h-9 rounded-lg border bg-background px-2 text-sm"
          aria-label="Filter by plan"
        >
          <option value="all">All plans</option>
          <option value="basic">Basic</option>
          <option value="standard">Standard</option>
          <option value="pro">Pro</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-lg border bg-background px-2 text-sm"
          aria-label="Filter by payment status"
        >
          <option value="all">All payment states</option>
          <option value="paid">Paid</option>
          <option value="partial">Part paid</option>
          <option value="outstanding">Outstanding</option>
          <option value="free">Free</option>
        </select>
        <ExportButton month={month} />
      </div>

      <div className="max-h-96 overflow-x-auto rounded-2xl border">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-secondary/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3">School</th>
              <th className="p-3">Plan</th>
              <th className="p-3">Pupils</th>
              <th className="p-3">Buses</th>
              <th className="p-3">Monthly</th>
              <th className="p-3">Direct</th>
              <th className="p-3">Allocated</th>
              <th className="p-3">Result</th>
              <th className="p-3">Margin</th>
              <th className="p-3">Payment</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.orgId} className="border-t">
                <td className="p-3 font-medium">{row.name}</td>
                <td className="p-3">{row.planLabel}</td>
                <td className="p-3">
                  {row.pupils}
                  <span className="text-xs text-muted-foreground"> / {row.capacity}</span>
                </td>
                <td className="p-3">{row.buses}</td>
                <td className="p-3">{formatNaira(row.monthlyNaira)}</td>
                <td className="p-3">{formatNaira(row.directNaira)}</td>
                <td className="p-3">{formatNaira(row.allocatedNaira)}</td>
                <td className="p-3">{formatNaira(row.operatingResultNaira)}</td>
                <td className="p-3">{row.operatingMargin}%</td>
                <td className="p-3">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-semibold",
                      row.paymentStatus === "paid"
                        ? "bg-checkin/20 text-checkin"
                        : row.paymentStatus === "outstanding"
                          ? "bg-destructive/10 text-destructive"
                          : "bg-secondary",
                    )}
                  >
                    {row.paymentStatus}
                  </span>
                </td>
                <td className="p-3">
                  <Button size="sm" variant="ghost" onClick={() => setSelected(row)}>
                    Open
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="p-6 text-center text-muted-foreground">
                  No schools match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <SchoolDetail school={selected} month={month} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

function SchoolDetail({
  school,
  month,
  onClose,
}: {
  school: SchoolFinance;
  month: string;
  onClose: () => void;
}) {
  const fetchSchool = useServerFn(getSchoolFinance);
  const saveSubscription = useServerFn(saveSchoolSubscription);
  const saveUsage = useServerFn(recordUsage);
  const queryClient = useQueryClient();

  const detail = useQuery({
    queryKey: ["finance-school", school.orgId, month],
    queryFn: () => fetchSchool({ data: { orgId: school.orgId, month } }),
  });

  const [plan, setPlan] = useState(school.plan);
  const [capacity, setCapacity] = useState(school.capacity);
  const [monthly, setMonthly] = useState(school.monthlyNaira);
  const [cycle, setCycle] = useState(school.billingCycle);
  const [grace, setGrace] = useState(school.graceUntil?.slice(0, 10) ?? "");
  const [usage, setUsage] = useState({
    gpsHours: 0,
    journeys: 0,
    sms: 0,
    whatsapp: 0,
    push: 0,
    storageGb: 0,
  });

  const overridePlan = useServerFn(overrideSchoolPlan);
  const [ovPlan, setOvPlan] = useState<SchoolFinance["plan"]>(school.plan);
  const [ovMonths, setOvMonths] = useState(1);
  const [ovReason, setOvReason] = useState("");
  const [ovSaving, setOvSaving] = useState(false);

  const overrideEffect =
    ovPlan === "pro"
      ? "Pro: unlimited branches, 3 buses at the main branch and 2 at each extra branch."
      : ovPlan === "standard"
        ? "Standard: one branch and 3 buses."
        : "Basic: one branch, no buses.";

  async function applyOverride() {
    setOvSaving(true);
    try {
      const res = await overridePlan({
        data: {
          orgId: school.orgId,
          plan: ovPlan,
          months: ovMonths,
          ...(ovReason.trim() ? { reason: ovReason.trim() } : {}),
        },
      });
      if (res.ok) {
        toast.success(
          `${school.name} is on ${ovPlan === "pro" ? "Pro" : ovPlan === "standard" ? "Standard" : "Basic"} until ${res.data.paidUntil}.`,
        );
        setOvReason("");
        void queryClient.invalidateQueries({ queryKey: ["finance-overview"] });
        void detail.refetch();
      } else toast.error(res.error);
    } finally {
      setOvSaving(false);
    }
  }

  return (
    <div className="rounded-3xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">{school.name}</h2>
          <p className="text-sm text-muted-foreground">
            {school.pupils} active pupils of {school.capacity} · {school.buses} active buses ·{" "}
            {school.branches} {school.branches === 1 ? "school" : "schools"}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Recognised revenue", formatNaira(school.recognisedNaira)],
          ["Collected", formatNaira(school.collectedNaira)],
          ["Direct costs", formatNaira(school.directNaira)],
          ["Allocated costs", formatNaira(school.allocatedNaira)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-secondary/60 p-3">
            <p className="text-xs uppercase text-muted-foreground">{label}</p>
            <p className="font-semibold">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4">
        <p className="font-semibold">Support override: put this school on a plan now</p>
        <p className="mt-1 text-xs text-muted-foreground">
          For a school that has paid, or whose payment is confirmed while checkout is stuck. This
          turns the plan on with no payment, so buses, branches, parent emails and gate scanning
          keep working while the payment is sorted out. Write why, so the payment can be matched
          to it later. Every override is recorded.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          On their record now: {school.planLabel} ·{" "}
          {school.paidUntil
            ? `paid until ${new Date(school.paidUntil).toLocaleDateString("en-NG", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}`
            : "not paid"}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="block text-sm">
            Plan
            <select
              value={ovPlan}
              onChange={(e) => setOvPlan(e.target.value as SchoolFinance["plan"])}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            >
              <option value="basic">Basic</option>
              <option value="standard">Standard</option>
              <option value="pro">Pro</option>
            </select>
          </label>
          <label className="block text-sm">
            Paid for
            <select
              value={ovMonths}
              onChange={(e) => setOvMonths(Number(e.target.value))}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            >
              <option value={1}>1 month</option>
              <option value={3}>3 months</option>
              <option value={6}>6 months</option>
              <option value={12}>12 months</option>
            </select>
          </label>
          <label className="block text-sm">
            Why
            <input
              value={ovReason}
              onChange={(e) => setOvReason(e.target.value)}
              placeholder="Payment ref, support call…"
              maxLength={300}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{overrideEffect}</p>
        <Button className="mt-3" size="sm" disabled={ovSaving} onClick={() => void applyOverride()}>
          {ovSaving ? <GoGuardLoader /> : <ShieldAlert />} Override plan
        </Button>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border p-4">
          <p className="font-semibold">Subscription terms</p>
          <p className="text-xs text-muted-foreground">
            Changing these terms affects future billing only. Past months stay frozen.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <label className="block">
              Plan
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value as typeof plan)}
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              >
                <option value="basic">Basic</option>
                <option value="standard">Standard</option>
                <option value="pro">Pro</option>
              </select>
            </label>
            <label className="block">
              Cycle
              <select
                value={cycle}
                onChange={(e) => setCycle(e.target.value as typeof cycle)}
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              >
                <option value="monthly">Monthly</option>
                <option value="termly">Termly</option>
              </select>
            </label>
            <label className="block">
              Pupil capacity
              <input
                type="number"
                min={0}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              />
            </label>
            <label className="block">
              Monthly amount (₦)
              <input
                type="number"
                min={0}
                value={monthly}
                onChange={(e) => setMonthly(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              />
            </label>
            <label className="col-span-2 block">
              Grace until
              <input
                type="date"
                value={grace}
                onChange={(e) => setGrace(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              />
            </label>
          </div>
          <Button
            className="mt-3"
            size="sm"
            onClick={async () => {
              const res = await saveSubscription({
                data: {
                  orgId: school.orgId,
                  plan,
                  pupilCapacity: capacity,
                  includedBuses: school.buses,
                  extraSchools: Math.max(0, school.branches - 1),
                  billingCycle: cycle,
                  monthlyNaira: monthly,
                  status: "active",
                  ...(grace ? { graceUntil: grace } : {}),
                  reason: "Terms updated from the finance dashboard",
                },
              });
              if (res.ok) {
                toast.success("Subscription terms saved.");
                void queryClient.invalidateQueries({ queryKey: ["finance-overview"] });
              } else toast.error(res.error);
            }}
          >
            <Save /> Save terms
          </Button>
        </div>

        <div className="rounded-2xl border p-4">
          <p className="font-semibold">Record usage for {monthLabel(month)}</p>
          <p className="text-xs text-muted-foreground">
            Enter what providers actually reported. Nothing here is guessed.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {(
              [
                ["GPS hours", "gpsHours"],
                ["Journeys", "journeys"],
                ["SMS sent", "sms"],
                ["WhatsApp sent", "whatsapp"],
                ["Push sent", "push"],
                ["File storage (GB)", "storageGb"],
              ] as [string, keyof typeof usage][]
            ).map(([label, key]) => (
              <label key={key} className="block">
                {label}
                <input
                  type="number"
                  min={0}
                  value={usage[key as keyof typeof usage]}
                  onChange={(e) =>
                    setUsage((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))
                  }
                  className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
                />
              </label>
            ))}
          </div>
          <Button
            className="mt-3"
            size="sm"
            variant="outline"
            onClick={async () => {
              const res = await saveUsage({
                data: {
                  orgId: school.orgId,
                  month,
                  gpsMinutes: Math.round(usage.gpsHours * 60),
                  journeys: usage.journeys,
                  smsSent: usage.sms,
                  whatsappSent: usage.whatsapp,
                  pushSent: usage.push,
                  fileBytes: Math.round(usage.storageGb * 1024 ** 3),
                },
              });
              if (res.ok) {
                toast.success("Usage recorded.");
                void detail.refetch();
              } else toast.error(res.error);
            }}
          >
            <Plus /> Record usage
          </Button>
        </div>
      </div>

      {detail.data?.ok && detail.data.data.history.length > 0 && (
        <div className="mt-5 overflow-x-auto rounded-2xl border">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-secondary/60 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Month</th>
                <th className="p-2">Pupils</th>
                <th className="p-2">Revenue</th>
                <th className="p-2">Direct</th>
                <th className="p-2">Allocated</th>
                <th className="p-2">Result</th>
                <th className="p-2">Margin</th>
              </tr>
            </thead>
            <tbody>
              {detail.data.data.history.map((row) => (
                <tr key={row.month} className="border-t">
                  <td className="p-2">{monthLabel(row.month)}</td>
                  <td className="p-2">{row.pupils}</td>
                  <td className="p-2">{formatNaira(row.recognisedNaira)}</td>
                  <td className="p-2">{formatNaira(row.directNaira)}</td>
                  <td className="p-2">{formatNaira(row.allocatedNaira)}</td>
                  <td className="p-2">{formatNaira(row.operatingResultNaira)}</td>
                  <td className="p-2">{row.operatingMargin}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* -------------------------------- Expenses ----------------------------- */

function Expenses() {
  const fetchExpenses = useServerFn(listExpenses);
  const createExpense = useServerFn(saveExpense);
  const archive = useServerFn(archiveExpense);
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["expenses"], queryFn: () => fetchExpenses({ data: {} }) });
  const [form, setForm] = useState({
    name: "",
    category: "fixed" as "fixed" | "variable",
    provider: "",
    amount: 0,
    paidOn: new Date().toISOString().slice(0, 10),
    isRecurring: false,
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <div className="rounded-2xl border bg-card p-4">
        <p className="flex items-center gap-2 font-semibold">
          <Receipt className="size-4" /> Add an expense
        </p>
        <div className="mt-3 space-y-2 text-sm">
          <label className="block">
            Name
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              placeholder="VPS hosting"
            />
          </label>
          <label className="block">
            Category
            <select
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value as "fixed" | "variable" })
              }
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            >
              <option value="fixed">Fixed</option>
              <option value="variable">Variable</option>
            </select>
          </label>
          <label className="block">
            Provider
            <input
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            />
          </label>
          <label className="block">
            Amount (₦)
            <input
              type="number"
              min={0}
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: Number(e.target.value) || 0 })}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            />
          </label>
          <label className="block">
            Payment date
            <input
              type="date"
              value={form.paidOn}
              onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isRecurring}
              onChange={(e) => setForm({ ...form, isRecurring: e.target.checked })}
            />
            Recurring every month
          </label>
        </div>
        <Button
          className="mt-3 w-full"
          size="sm"
          onClick={async () => {
            const res = await createExpense({
              data: {
                name: form.name,
                category: form.category,
                provider: form.provider || undefined,
                amountNaira: form.amount,
                paidOn: form.paidOn,
                isRecurring: form.isRecurring,
              },
            });
            if (res.ok) {
              toast.success("Expense saved.");
              setForm({ ...form, name: "", provider: "", amount: 0 });
              void queryClient.invalidateQueries({ queryKey: ["expenses"] });
            } else toast.error(res.error);
          }}
        >
          <Plus /> Save expense
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          Expenses are archived, never deleted, so history stays intact.
        </p>
      </div>

      <div className="rounded-2xl border">
        {q.isLoading ? (
          <Loading />
        ) : !q.data?.ok ? (
          <ErrorBox text={q.data ? q.data.error : "Could not load expenses."} />
        ) : (
          <div className="max-h-96 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-secondary/60 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Provider</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Paid</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="p-3 font-medium">{row.name}</td>
                    <td className="p-3 capitalize">{row.category}</td>
                    <td className="p-3">{row.provider ?? "Not stated"}</td>
                    <td className="p-3">{formatNaira(row.amount_naira)}</td>
                    <td className="p-3">{row.paid_on}</td>
                    <td className="p-3">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const res = await archive({ data: { id: row.id } });
                          if (res.ok) {
                            toast.success("Expense archived.");
                            void queryClient.invalidateQueries({ queryKey: ["expenses"] });
                          } else toast.error(res.error);
                        }}
                      >
                        <Archive /> Archive
                      </Button>
                    </td>
                  </tr>
                ))}
                {q.data.data.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-muted-foreground">
                      No expenses recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------- Pricing ----------------------------- */

function PricingAdmin() {
  const fetchPricing = useServerFn(getPricingAdmin);
  const save = useServerFn(savePricing);
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["pricing-admin"], queryFn: () => fetchPricing() });
  const [draft, setDraft] = useState<PricingConfig | null>(null);
  const [reason, setReason] = useState("");

  const config = draft ?? (q.data?.ok ? q.data.data.config : null);
  const bandRows = useMemo(() => (config ? config.tiers : []), [config]);

  if (q.isLoading) return <Loading />;
  if (!q.data?.ok) return <ErrorBox text={q.data ? q.data.error : "Could not load pricing."} />;
  if (!config) return <ErrorBox text="Could not load pricing." />;

  const update = (fn: (next: PricingConfig) => void) => {
    const next: PricingConfig = JSON.parse(JSON.stringify(config)) as PricingConfig;
    fn(next);
    setDraft(next);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border bg-card p-5">
        <p className="flex items-center gap-2 font-semibold">
          <CircleDollarSign className="size-4" /> Pupil bands
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Band</th>
                <th className="p-2">From</th>
                <th className="p-2">To</th>
                <th className="p-2">Basic ₦</th>
                <th className="p-2">Standard ₦</th>
                <th className="p-2">Pro ₦</th>
              </tr>
            </thead>
            <tbody>
              {bandRows.map((tier, index) => (
                <tr key={tier.id} className="border-t">
                  <td className="p-2">{tier.label}</td>
                  <td className="p-2">{tier.minPupils}</td>
                  <td className="p-2">{tier.maxPupils}</td>
                  {(["basic", "standard", "pro"] as const).map((plan) => (
                    <td key={plan} className="p-2">
                      <input
                        type="number"
                        min={0}
                        value={tier.amounts[plan]}
                        onChange={(e) =>
                          update((next) => {
                            const row = next.tiers[index];
                            if (row) row.amounts[plan] = Number(e.target.value) || 0;
                          })
                        }
                        className="h-8 w-24 rounded-lg border bg-background px-2"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <p className="font-semibold">Add-ons and billing</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["Extra bus ₦/month", "extraBusNaira"],
              ["Second school ₦/month", "extraSchoolNaira"],
              ["Buses per second school", "extraSchoolBuses"],
              ["Third school ₦/month", "extraBranchNaira"],
              ["Buses per third school", "extraBranchBuses"],
              ["Termly months", "termlyMonths"],
              ["Termly discount %", "termlyDiscountPercent"],
              ["Grace days", "graceDays"],
              ["Pupils above top band ₦", "overagePupilNaira"],
            ] as [string, string][]
          ).map(([label, key]) => (
            <label key={key} className="block text-sm">
              {label}
              <input
                type="number"
                min={0}
                value={Number(config[key as keyof PricingConfig])}
                onChange={(e) =>
                  update((next) => {
                    (next as unknown as Record<string, number>)[key] = Number(e.target.value) || 0;
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              />
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Included buses: Basic {config.includedBuses.basic}, Standard{" "}
          {config.includedBuses.standard}, Pro {config.includedBuses.pro}.
        </p>
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <p className="font-semibold">Cost rates used for profitability</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["GPS per hour ₦", "gpsPerHourNaira"],
              ["Per journey ₦", "journeyNaira"],
              ["Per push ₦", "pushNaira"],
              ["Per SMS ₦", "smsNaira"],
              ["Per WhatsApp ₦", "whatsappNaira"],
              ["Storage per GB ₦", "storagePerGbNaira"],
              ["Payment processing %", "paymentProcessingPercent"],
            ] as [string, string][]
          ).map(([label, key]) => (
            <label key={key} className="block text-sm">
              {label}
              <input
                type="number"
                min={0}
                step="0.01"
                value={config.costRates[key as keyof PricingConfig["costRates"]]}
                onChange={(e) =>
                  update((next) => {
                    (next.costRates as unknown as Record<string, number>)[key] =
                      Number(e.target.value) || 0;
                  })
                }
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
              />
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Direct costs are calculated from recorded usage multiplied by these rates. Leave a rate at
          zero until you know your actual provider cost.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 text-sm">
          Reason for the change
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. new provider pricing from January"
            className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
          />
        </label>
        <Button
          onClick={async () => {
            const res = await save({
              data: {
                tiers: config.tiers.flatMap((tier) =>
                  (["basic", "standard", "pro"] as const).map((plan) => ({
                    plan,
                    minPupils: tier.minPupils,
                    maxPupils: tier.maxPupils,
                    label: tier.label,
                    amountNaira: tier.amounts[plan],
                  })),
                ),
                extras: {
                  includedBuses: config.includedBuses,
                  extraBusNaira: config.extraBusNaira,
                  extraSchoolNaira: config.extraSchoolNaira,
                  extraSchoolBuses: config.extraSchoolBuses,
                  extraBranchNaira: config.extraBranchNaira,
                  extraBranchBuses: config.extraBranchBuses,
                  overagePupilNaira: config.overagePupilNaira,
                  termlyMonths: config.termlyMonths,
                  termlyDiscountPercent: config.termlyDiscountPercent,
                  graceDays: config.graceDays,
                  currency: config.currency,
                },
                costRates: config.costRates,
                reason: reason || "Pricing updated",
              },
            });
            if (res.ok) {
              toast.success("Pricing saved. Existing subscriptions are unchanged.");
              setDraft(null);
              setReason("");
              void queryClient.invalidateQueries({ queryKey: ["pricing-admin"] });
            } else toast.error(res.error);
          }}
        >
          <Save /> Save price table
        </Button>
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <p className="font-semibold">Change history</p>
        <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1 text-sm">
          {q.data.data.changes.map((row) => (
            <li key={row.id} className="rounded-xl bg-secondary/50 p-3">
              <p className="font-medium">
                {row.subject} · {new Date(row.created_at).toLocaleString("en-NG")}
              </p>
              <p className="text-xs text-muted-foreground">
                {row.actor_email ?? "System"} · {row.reason ?? "No reason given"}
              </p>
            </li>
          ))}
          {q.data.data.changes.length === 0 && (
            <li className="text-muted-foreground">No changes recorded yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

/* --------------------------------- Bits -------------------------------- */

function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof TrendingUp;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="flex items-center gap-2 font-semibold">
        <Icon className="size-4" /> {title}
      </p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-16">
      <GoGuardLoader className="size-6 text-muted-foreground" />
    </div>
  );
}

function ErrorBox({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
      <p className="flex items-center gap-2 font-semibold text-destructive">
        <ShieldAlert className="size-4" /> {text}
      </p>
      <p className="mt-2 text-muted-foreground">
        If this is the first visit, run supabase/pricing-engine.sql in Supabase and grant your
        account the super_admin role in the user_roles table.
      </p>
    </div>
  );
}

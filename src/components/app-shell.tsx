import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  Bus,
  CalendarCheck,
  Clock,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanLine,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";

import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { accessOf, useMe } from "@/hooks/use-me";
import { startOnboardingMonth } from "@/lib/referral.functions";
import { termsFor } from "@/lib/org-terms";
import { pagesFor, type AppPage } from "@/lib/access";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { TrialBanner } from "@/components/trial-banner";
import { TwoStepGate } from "@/components/two-step-gate";
import { GuardLauncher } from "@/components/intelligence/guard-launcher";
import { setSelectedBranch, useBranch } from "@/hooks/use-branch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export function AppShell({
  children,
  adminOnly,
  tone = "light",
}: {
  children: ReactNode;
  adminOnly?: boolean;
  tone?: "light" | "dark";
}) {
  const { data: me, isLoading } = useMe();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const terms = termsFor(me?.org?.type);
  const [menuOpen, setMenuOpen] = useState(false);
  const startPromo = useServerFn(startOnboardingMonth);

  // School admins stay signed in while active. After 30 minutes of inactivity
  // the session ends, so the next visit shows the login page instead of the
  // two-step challenge.
  useEffect(() => {
    if (!me?.isAdmin) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reset = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void supabase.auth.signOut().then(() => {
          queryClient.clear();
          navigate({ to: "/auth", replace: true });
        });
      }, 30 * 60_000);
    };
    const events = ["pointerdown", "keydown", "mousemove", "touchstart", "visibilitychange"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [me?.isAdmin, navigate, queryClient]);

  // Every new school gets one free month, on any plan. It starts on the first
  // visit after signing in, once per school, and the server remembers it so it
  // is never given twice.
  useEffect(() => {
    if (!me?.isAdmin || !me.org) return;
    const key = `goguard.onboarding.${me.org.id}`;
    if (sessionStorage.getItem(key)) return;
    void startPromo()
      .then((result) => {
        // Only remember it once the server answered, so a two-step sign-in that
        // finishes later still gets the month.
        sessionStorage.setItem(key, "1");
        if (result.started) void queryClient.invalidateQueries({ queryKey: ["me"] });
      })
      .catch(() => {});
  }, [me?.isAdmin, me?.org?.id, startPromo, queryClient]);

  // The menu is a side panel, so it never sits on top of the page content.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [menuOpen]);

  const nav: { to: AppPage; label: string; icon: typeof LayoutDashboard }[] = [
    { to: "/dashboard", label: "Live", icon: LayoutDashboard },
    { to: "/members", label: terms.members, icon: Users },
    { to: "/scanner", label: "Scanner", icon: ScanLine },
    { to: "/reports", label: "Reports", icon: BarChart3 },
    { to: "/attendance", label: "Attendance", icon: CalendarCheck },
    { to: "/fleet", label: "Fleet", icon: Bus },
    { to: "/inbox", label: "Inbox", icon: Inbox },
    { to: "/settings", label: "Settings", icon: Settings },
  ];
  const access = accessOf(me);
  const allowed = pagesFor(access);
  const visible = nav.filter((n) => allowed.includes(n.to));
  const branch = useBranch();
  // Warm the menu pages in the background once the screen is up, so tapping
  // any of them opens instantly instead of fetching its code on the tap.
  const warmPages = visible.map((n) => n.to).join(",");
  useEffect(() => {
    const pages = warmPages.split(",").filter(Boolean) as AppPage[];
    if (!pages.length) return;
    const warm = () => {
      for (const to of pages) void router.preloadRoute({ to }).catch(() => {});
    };
    const idle = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (idle) {
      const id = idle(warm, { timeout: 3000 });
      return () =>
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warm, 800);
    return () => clearTimeout(timer);
  }, [warmPages, router]);
  const roleLabel = me?.isAdmin
    ? me.branchId
      ? "Branch administrator"
      : branch.multi
        ? "Headquarters"
        : "Administrator"
    : me?.isBus
      ? "Bus login"
      : "Gate staff";
  // A guard's phone is the scanner and nothing else, so it gets no admin menu.
  const simple = !!me?.isGuard && !me?.isAdmin;

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    // A saved phone app stays in its own sign-in instead of opening the site.
    const to = simple ? "/gate-scanner/signin" : me?.isBus ? "/bus-app/signin" : "/auth";
    navigate({ to, replace: true });
  }

  return (
    <div className={cn("min-h-screen", tone === "dark" && "dark bg-background text-foreground")}>
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Brand to={simple ? "/gate-scanner" : "/dashboard"} />
          {me?.org && (
            <div className="hidden min-w-0 max-w-60 flex-col justify-center gap-0.5 border-l pl-4 leading-tight sm:flex">
              <p className="truncate text-sm font-medium">
                {!me.branchId && branch.branch && !branch.branch.is_main
                  ? branch.branch.name
                  : me.org.name}
              </p>
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">
                  {roleLabel}
                </span>
                {me.branchId && branch.multi && (
                  <span className="truncate">{branch.nameOf(me.branchId)}</span>
                )}
              </p>
            </div>
          )}
          {!simple && branch.canSwitch && (
            <div className="hidden md:block">
              <Select
                value={branch.branchId ?? "all"}
                onValueChange={(v) => setSelectedBranch(v === "all" ? null : v)}
              >
                <SelectTrigger className="h-9 w-auto min-w-36 max-w-48 gap-1.5" aria-label="Branch">
                  <Building2 className="size-4 shrink-0 text-muted-foreground" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All branches</SelectItem>
                  {branch.branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {!simple && (
            <nav className="ml-auto hidden items-center gap-1 md:flex">
              {me?.isSuperAdmin && (
                <>
                  <a
                    href="/finance"
                    className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    Finance
                  </a>
                  <a
                    href="/intelligence"
                    className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    Intelligence
                  </a>
                </>
              )}
              {visible.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  activeProps={{ className: "bg-secondary text-foreground" }}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={signOut}
            className={cn("ml-auto", !simple && "md:ml-0")}
            aria-label="Sign out"
          >
            <LogOut /> <span className="hidden sm:inline">Sign out</span>
          </Button>
          {/* A guard's phone is the scanner: no pages, so nothing to open. */}
          {!simple && (
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-controls="app-menu"
            >
              <Menu />
            </Button>
          )}
        </div>
      </header>

      {!simple && menuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
          />
          <aside
            id="app-menu"
            aria-label="Main menu"
            className="absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col border-r bg-background shadow-2xl"
          >
            <div className="flex h-16 items-center justify-between border-b px-4">
              <Brand to={simple ? "/gate-scanner" : "/dashboard"} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
              >
                <X />
              </Button>
            </div>
            {me?.org && (
              <div className="border-b px-4 py-3 leading-tight">
                <p className="truncate text-sm font-medium">
                  {!me.branchId && branch.branch && !branch.branch.is_main
                    ? branch.branch.name
                    : me.org.name}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {roleLabel}
                  {me.branchId && branch.multi && ` · ${branch.nameOf(me.branchId)}`}
                </p>
              </div>
            )}
            {!simple && branch.canSwitch && (
              <div className="border-b px-4 py-3">
                <label
                  htmlFor="menu-branch"
                  className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  School
                </label>
                <select
                  id="menu-branch"
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={branch.branchId ?? "all"}
                  onChange={(e) =>
                    setSelectedBranch(e.target.value === "all" ? null : e.target.value)
                  }
                >
                  <option value="all">All schools</option>
                  {branch.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {me?.isSuperAdmin && (
                <>
                  <a
                    href="/finance"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    <BarChart3 className="size-5 shrink-0" /> Finance
                  </a>
                  <a
                    href="/intelligence"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    <Sparkles className="size-5 shrink-0" /> Intelligence
                  </a>
                </>
              )}
              {visible.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  activeProps={{ className: "bg-secondary text-foreground" }}
                >
                  <n.icon className="size-5 shrink-0" />
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="border-t p-3">
              <Button variant="ghost" className="w-full justify-start" onClick={signOut}>
                <LogOut /> Sign out
              </Button>
            </div>
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6">
        {isLoading ? (
          <div className="flex justify-center py-24">
            <GoGuardLoader className="size-6 text-muted-foreground" />
          </div>
        ) : !me?.org && me?.pendingRequest ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <Clock className="mx-auto size-10 text-muted-foreground" />
            <h1 className="mt-4 text-2xl font-bold">
              {me.pendingRequest.status === "declined"
                ? "Request declined"
                : "Waiting for approval"}
            </h1>
            <p className="mt-2 text-muted-foreground">
              {me.pendingRequest.status === "declined"
                ? "The school didn't approve this account."
                : "Your school will approve your gate staff account soon. Check back later."}
            </p>
          </div>
        ) : !me?.org ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <h1 className="text-2xl font-bold">No organisation linked</h1>
            <p className="mt-2 text-muted-foreground">
              This account isn't connected to a school or organisation. Ask your administrator to
              add you, or register a new one.
            </p>
            <Button asChild className="mt-6">
              <Link to="/signup">Register</Link>
            </Button>
          </div>
        ) : me.isBus && !me.isAdmin ? (
          <Navigate to="/bus-app" replace />
        ) : adminOnly && !me.isAdmin ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <h1 className="text-2xl font-bold">Administrator access required</h1>
            <p className="mt-2 text-muted-foreground">
              Your gate staff account can view activity and scan passes, but can't change settings.
            </p>
            <Button asChild className="mt-6">
              <Link to="/gate-scanner">Open scanner</Link>
            </Button>
          </div>
        ) : (
          <MaybeTwoStep admin={me.isAdmin}>
            {me.isAdmin && (
              <div className="mb-6">
                <TrialBanner org={me.org} />
              </div>
            )}
            {children}
            {/* Guard's entry point sits behind the same two-step gate as the
                dashboard, so it is never a way around it. */}
            {me.isAdmin && <GuardLauncher />}
          </MaybeTwoStep>
        )}
      </main>
    </div>
  );
}

function MaybeTwoStep({ admin, children }: { admin: boolean; children: ReactNode }) {
  return admin ? <TwoStepGate>{children}</TwoStepGate> : <>{children}</>;
}

import { GoGuardLoader } from "@/components/goguard-loader";
import { GateMark } from "@/components/brand";
import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Smartphone, AlertCircle, RefreshCw, MapPin, Bus, CheckCircle2, Clock, UserRound, Bell, WifiOff, LogOut, Phone, Home, School, Inbox, Settings2, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { format, formatDistanceToNow } from "date-fns";

import { getParentChildStatus, registerParentWebAuthn } from "@/lib/parent-pwa.functions";
import { registerParentDevice } from "@/lib/parent-app.functions";
import { parentDeviceId, parentDeviceName } from "@/lib/parent-device";
import { drainParentEmails } from "@/lib/email-retry.functions";
import { useParentInboxState } from "@/hooks/use-parent-inbox";
import { FAMILY_CHANGED, useParentLive } from "@/hooks/use-parent-live";
import { runParentPickupWatch } from "@/lib/pickup-watch.functions";
import { getPushPublicKey, subscribePush } from "@/lib/push-notifications.server";
import { ParentInstallGuide } from "@/components/parent-install-guide";
import { ParentTodayActions, ParentAwayToggle } from "@/components/parent/parent-today";
import { ParentInboxView } from "@/components/parent/parent-inbox-view";
import { ParentSettingsView } from "@/components/parent/parent-settings-view";
import {
  clearParentPin,
  hasParentPin,
  isParentUnlocked,
  parentPinMatches,
  unlockParentSession,
} from "@/lib/parent-pin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { termsFor } from "@/lib/org-terms";

const pwaTokenSchema = z.string().regex(/^[a-f0-9]{64}$/i);

/** Set once this phone has been asked about alerts, so it is asked once. */
const ALERTS_ASKED_KEY = "goguard_alerts_asked";

export const Route = createFileRoute("/parent/app/$token")({
  head: () => ({
    meta: [
      { title: "GoGuard" },
      { name: "theme-color", content: "#1d3a30" },
      { name: "apple-mobile-web-app-title", content: "GoGuard" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
    ],
    links: [
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "icon", href: "/favicon-32x32.png", type: "image/png" },
    ],
  }),
  // A notification opens the app on the right screen: the inbox for a message,
  // the child's own screen for a scan or a drop-off.
  validateSearch: z
    .object({
      tab: z.enum(["home", "inbox", "settings"]).optional(),
      child: z.string().optional(),
      message: z.string().optional(),
    })
    .optional(),
  loader: async ({ params }) => {
    const result = pwaTokenSchema.safeParse(params.token);
    if (!result.success) throw new Error("Invalid token");
    return { pwaToken: result.data };
  },
  component: ParentAppLayout,
});
function ParentAppLayout() {
  const { pwaToken } = Route.useLoaderData();
  const opened = Route.useSearch();
  // The school's own name sits beside the brand, so the app always says which
  // school a family belongs to.
  const [orgName, setOrgName] = useState<string | null>(null);
  const [tab, setTab] = useState<"home" | "inbox" | "settings">(opened?.tab ?? "home");
  // One socket for the whole app: a scan, a bus tap or a message reaches this
  // phone the moment it is recorded, not on the next poll.
  useParentLive(pwaToken);
  // A PIN set on this phone keeps the app closed until it is entered. The
  // check runs after mount because local storage is not available on the server.
  const [lock, setLock] = useState<"checking" | "locked" | "open">("checking");

  useEffect(() => {
    setLock(hasParentPin() && !isParentUnlocked() ? "locked" : "open");
  }, []);

  useEffect(() => {
    if (orgName) document.title = orgName;
  }, [orgName]);

  // Register service worker for PWA and push notifications
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/parent-sw.js", { updateViaCache: "none" })
        // Phones keep an old copy of the worker until it is asked to check
        // again; without this an existing install never gains push support.
        .then((reg) => reg.update())
        .catch((err) => {
          console.warn("SW registration failed:", err);
        });
    }
  }, []);

  return (
    <div className="min-h-screen bg-background">
      {lock === "checking" ? (
        <div className="flex min-h-screen items-center justify-center">
          <GoGuardLoader className="size-7 text-primary" />
        </div>
      ) : lock === "locked" ? (
        <ParentPinLock onOpen={() => setLock("open")} />
      ) : (
        <>
          <ParentHeader pwaToken={pwaToken} orgName={orgName} />
          <main className="mx-auto w-full max-w-md pb-24 px-4 pt-5">
            {tab === "home" ? (
              <ParentChildStatus onOrgName={setOrgName} focusChildId={opened?.child} />
            ) : tab === "inbox" ? (
              <ParentInboxView
                pwaToken={pwaToken}
                focusChildId={opened?.child}
                focusMessageId={opened?.message}
              />
            ) : (
              <ParentSettingsView pwaToken={pwaToken} />
            )}
          </main>
          <ParentTabBar tab={tab} onChange={setTab} pwaToken={pwaToken} />
        </>
      )}
    </div>
  );
}

function ParentTabBar({
  tab,
  onChange,
  pwaToken,
}: {
  tab: "home" | "inbox" | "settings";
  onChange: (tab: "home" | "inbox" | "settings") => void;
  pwaToken: string;
}) {
  // The number on the inbox icon is the family's real unread count, and the
  // same number is put on the GoGuard icon on the Home Screen.
  const { unreadCount } = useParentInboxState(pwaToken);
  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (unreadCount > 0) void nav.setAppBadge?.(unreadCount)?.catch(() => {});
      else void nav.clearAppBadge?.()?.catch(() => {});
    } catch {
      // The Badging API is not in every browser; the in-app count still shows.
    }
    // The Home Screen icon badge is also kept by the service worker, so it can
    // be raised while the app is closed and a notification arrives.
    navigator.serviceWorker?.controller?.postMessage({ type: "badge-count", count: unreadCount });
  }, [unreadCount]);

  const items = [
    { id: "home" as const, label: "Home", icon: Home },
    { id: "inbox" as const, label: "Inbox", icon: Inbox },
    { id: "settings" as const, label: "Settings", icon: Settings2 },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur"
      aria-label="Parent app sections"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around pb-[env(safe-area-inset-bottom)]">
        {items.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <span className="relative">
                <Icon className="size-5" />
                {item.id === "inbox" && unreadCount > 0 && (
                  <span
                    className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-4 text-white"
                    aria-label={`${unreadCount} unread`}
                  >
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </span>
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** The phone's own PIN lock, shown before anything about the children. */
function ParentPinLock({ onOpen }: { onOpen: () => void }) {
  const { pwaToken } = Route.useLoaderData();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setWrong(false);
    try {
      if (await parentPinMatches(pin)) {
        unlockParentSession();
        onOpen();
      } else {
        setWrong(true);
        setPin("");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <div className="text-center">
        <KeyRound className="mx-auto size-9 text-primary" />
        <h1 className="mt-3 text-2xl font-bold">Enter your PIN</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          This phone is locked so only you can see your children's status.
        </p>
      </div>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          className="w-full rounded-xl border bg-background px-4 py-3 text-center text-2xl tracking-[0.4em]"
          aria-label="PIN"
        />
        {wrong && <p className="text-center text-sm text-destructive">That PIN isn't right.</p>}
        <Button type="submit" variant="signal" className="w-full" disabled={busy || pin.length < 4}>
          {busy ? <GoGuardLoader /> : "Open"}
        </Button>
        <button
          type="button"
          className="w-full text-center text-xs text-muted-foreground underline"
          onClick={() => {
            clearParentPin();
            onOpen();
          }}
        >
          Forgot the PIN? Remove it on this phone
        </button>
        <a
          href={`/parent/${pwaToken}`}
          className="block text-center text-xs text-muted-foreground underline"
        >
          Use my access link instead
        </a>
      </form>
    </div>
  );
}

function ParentHeader({ pwaToken, orgName }: { pwaToken: string; orgName: string | null }) {
  return (
    <header className="sticky top-0 z-40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b">
      <div className="mx-auto max-w-md px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <GateMark className="size-7 shrink-0" />
          <span className="min-h-7 truncate font-display text-lg font-semibold">
            {orgName}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => {
              try {
                localStorage.removeItem("goguard_parent_token");
                localStorage.removeItem("goguard_parent_last_active");
              } catch {}
              window.location.href = "/";
            }}
            aria-label="Sign out"
          >
            <LogOut className="size-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}

function ParentChildStatus({
  onOrgName,
  focusChildId,
}: {
  onOrgName?: (name: string) => void;
  focusChildId?: string | undefined;
}) {
  const { pwaToken } = Route.useLoaderData();
  const getStatus = useServerFn(getParentChildStatus);
  const registerWebAuthn = useServerFn(registerParentWebAuthn);

  interface ChildStatus {
    id: string;
    name: string;
    class: string | null;
    branch: string | null;
    orgName: string;
    orgType: "school" | "estate" | "corporate" | string;
    emergencyPhone: string | null;
    photoPath: string | null;
    photoUrl: string | null;
    usesBus: boolean;
    gateStatus: string;
    place: string | null;
    statusAt: string | null;
    statusNote: string | null;
    parentLinkToken: string; // For push notifications
    latestGate: {
      action: string;
      at: string;
      guardian: string | null;
      guard: string | null;
    } | null;
    lastEvent: {
      label: string;
      at: string;
      by: string | null;
      byRole: "Guardian" | "Attendant" | "Driver" | "Guard" | "Crew" | null;
    } | null;
          bus: {
        bus: {
          id: string;
          number: string;
          plate: string | null;
          route: string | null;
          driver: string | null;
          driverPhone: string | null;
          attendant: string | null;
          attendantPhone: string | null;
        } | null;
      ride: {
        direction: string;
        startedAt: string | null;
        progress?: {
          total: number;
          done: number;
          percent: number;
          updatedAt?: string | null;
        } | null;
      } | null;
      lastSeen: {
        place: string;
        at: string | null;
        stale: boolean | null;
      } | null;
      journey: {
        direction: string;
        phase: string;
        startedAt: string | null;
      } | null;
      lastRide: {
        direction: string;
        startedAt: string | null;
        endedAt: string | null;
        outcome?: "dropped_home" | "dropped_school" | "not_recorded" | "not_on_bus";
        outcomeAt?: string | null;
      } | null;
      } | null;
    recentLogs: { type: string; at: string; label: string }[];
  }

  const [status, setStatus] = useState<{
    child: ChildStatus;
    children: ChildStatus[];
    parentLinkToken: string | null;
    hasWebAuthn: boolean;
    push?: { devices: number; lastUsedAt: string | null };
  } | null>(null);
  const [unlocked, setUnlocked] = useState(() => {
    // A 30-second inactivity window means switching tabs (or reopening the
    // app) right after using it does not force another Face ID prompt.
    try {
      const last = Number(localStorage.getItem("goguard_parent_last_active") || 0);
      return Date.now() - last < 30 * 60_000;
    } catch {
      return false;
    }
  });
  // Which child's card is open. The whole family comes down in one response, so
  // switching children is instant and does not need a round trip.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Recent activity can be read as arrivals, collections, or both.
  const [activity, setActivity] = useState<"all" | "drop" | "pickup">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showWebAuthnPrompt, setShowWebAuthnPrompt] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [notifState, setNotifState] = useState<"unknown" | "on" | "off" | "denied" | "unsupported">(
    "unknown",
  );
  // Asked by itself the first time this phone opens the app, so a parent who
  // does not read the small print still learns how alerts work.
  const [askAlerts, setAskAlerts] = useState(false);
  const askedAlerts = useRef(false);
  const drain = useServerFn(drainParentEmails);
  const registerDevice = useServerFn(registerParentDevice);
  const publicKeyFn = useServerFn(getPushPublicKey);
  const pickupWatch = useServerFn(runParentPickupWatch);
  const lastWatch = useRef(0);
  const lastDrain = useRef(0);
  const inFlight = useRef(false);
  const pendingRefresh = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Remember this link on the phone: the home-screen icon opens /parent/app/
  // and redirects here, and push notifications use it to deep-link back.
  useEffect(() => {
    try {
      localStorage.setItem("goguard_parent_token", pwaToken);
      // A home-screen app on iPhone does not share saved browser storage with
      // Safari, but it does share cookies, so the link is kept there too.
      document.cookie = `goguard_parent_token=${pwaToken}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax; Secure`;
    } catch {
      // Storage can be blocked in private browsing; the session still works.
    }
    navigator.serviceWorker?.ready
      .then((reg) => reg.active?.postMessage({ type: "parent-token", token: pwaToken }))
      .catch(() => {});
  }, [pwaToken]);

  // Remember which phone is open, so the family sees its own devices and the
  // first phone keeps the right to remove the others.
  useEffect(() => {
    const deviceId = parentDeviceId();
    void registerDevice({
      data: {
        pwaToken,
        deviceId,
        label: parentDeviceName(),
        userAgent: navigator.userAgent,
      },
    }).catch(() => {
      // A phone that cannot be saved still opens the app.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pwaToken]);

  async function loadStatus(force = false) {
    if (inFlight.current && !force) return;
    inFlight.current = true;
    try {
      setError(null);
      const data = await getStatus({ data: { pwaToken } });
      setStatus(data);
      // A notification for one child opens on that child.
      if (focusChildId && data.children?.some((c) => c.id === focusChildId)) {
        setSelectedId(focusChildId);
      }
      if (data.child?.orgName) onOrgName?.(data.child.orgName);
      setLastUpdated(new Date());
      if (!data.hasWebAuthn) setUnlocked(true);
      // "Alerts on" must mean the server really holds this phone.
      if ("Notification" in window && Notification.permission === "granted") {
        setNotifState(data.push?.devices ? "on" : "off");
      }
      // The half-hour and one-hour pick-up warnings are checked here too, so
      // they still go out at the right minute without a scheduler. At most one
      // check every five minutes.
      if (Date.now() - lastWatch.current > 5 * 60_000) {
        lastWatch.current = Date.now();
        void pickupWatch({ data: { pwaToken } }).catch(() => {});
      }
      // A letter that failed on the first try is retried quietly while the
      // family uses the app, so no arrival is lost to one bad send.
      if (Date.now() - lastDrain.current > 5 * 60_000) {
        lastDrain.current = Date.now();
        void drain({ data: { limit: 10 } }).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load status");
    } finally {
      setLoading(false);
      setRefreshing(false);
      inFlight.current = false;
    }
  }

  /** One tap: read the latest gate and bus state now, and retry any email that
   * failed earlier, so the screen is right even when mail delivery isn't. */
  async function onRefresh() {
    setRefreshing(true);
    await loadStatus(true);
    try {
      await drain({ data: { limit: 10 } });
    } catch {
      // Email retry is best effort; the screen is already up to date.
    }
  }

  /** The app shell's socket says something for this family just changed, so
   * the screen re-reads at once instead of waiting for its own poll. */
  useEffect(() => {
    const soon = () => {
      if (pendingRefresh.current) clearTimeout(pendingRefresh.current);
      pendingRefresh.current = setTimeout(() => void loadStatus(), 200);
    };
    window.addEventListener(FAMILY_CHANGED, soon);
    return () => {
      if (pendingRefresh.current) clearTimeout(pendingRefresh.current);
      window.removeEventListener(FAMILY_CHANGED, soon);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A home-screen app can stay open for days and keep running the code it
   * loaded, so a new release never reaches the phone. This compares the page
   * the server is serving now with the one on screen and reloads when they
   * differ, no need to delete and re-add the icon.
   */
  useEffect(() => {
    const current = Array.from(document.querySelectorAll('script[src*="/assets/"]'))
      .map((el) => new URL((el as HTMLScriptElement).src).pathname)
      .sort()
      .join("|");
    if (!current) return;

    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch(window.location.pathname, {
          cache: "no-store",
          headers: { accept: "text/html" },
        });
        if (res.ok) {
          const html = await res.text();
          const fresh = Array.from(html.matchAll(/src="([^"]*\/assets\/[^"]+)"/g))
            .flatMap((m) => (m[1] ? [new URL(m[1], window.location.origin).pathname] : []))
            .sort()
            .join("|");
          if (fresh && fresh !== current) {
            window.location.reload();
            return;
          }
        }
      } catch {
        // Offline or a slow network: keep showing the app that is already open.
      } finally {
        busy = false;
      }
    };

    const interval = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    void loadStatus();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void loadStatus();
    }, 8_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadStatus();
    };
    const onOnline = () => void loadStatus();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [pwaToken]);

  useEffect(() => {
    // Never ask a parent to set up biometrics twice: once it is saved on the
    // server, the offer has done its job.
    if (status && !status.hasWebAuthn && !showWebAuthnPrompt) {
      if (window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
        PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then((available) => {
          if (available) {
            setShowWebAuthnPrompt(true);
          }
        });
      }
    }
  }, [status]);

  function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  /** Save this device as a notification target. Browsers only allow this from a
   * tap, so it is a button rather than something that runs on its own. */
  async function saveSubscription(): Promise<boolean> {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setNotifState("unsupported");
      return false;
    }
    if (Notification.permission === "denied") {
      setNotifState("denied");
      return false;
    }
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      setNotifState(permission === "denied" ? "denied" : "off");
      return false;
    }
    // Ask the server which key to subscribe with, so the phone and the sender
    // always use the same pair. The key baked in at build time is only a last
    // resort: it can be older than the key the server signs with, and a phone
    // that subscribes with it receives nothing without saying so.
    let serverKey: string | undefined;
    let serverCanSend: boolean | undefined;
    try {
      const info = await publicKeyFn();
      serverKey = info?.publicKey ?? undefined;
      serverCanSend = info?.supported;
    } catch {
      // Offline or an older deployment: fall back to the built-in key below.
    }
    const vapidPublicKey = serverKey ?? import.meta.env["VITE_VAPID_PUBLIC_KEY"];
    const parentLinkToken = status?.parentLinkToken ?? status?.child.parentLinkToken;
    if (!vapidPublicKey || !parentLinkToken) {
      setNotifState("unsupported");
      return false;
    }
    // The server has no signing key, so nothing it sends could ever arrive.
    // Saying so is better than showing "Alerts on" over a dead channel.
    if (serverCanSend === false) {
      setNotifState("unsupported");
      return false;
    }
    try {
      const registration = await navigator.serviceWorker.ready;
      const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
      let existing = await registration.pushManager.getSubscription();
      if (existing) {
        // A subscription made with an older key cannot receive anything, so it
        // is replaced. That is only safe when the phone actually reports the
        // key it was made with: when the key is hidden, unsubscribing recreated
        // a new subscription on every single visit and any alert sent in
        // between was lost.
        const current = existing.options?.applicationServerKey;
        if (current) {
          const currentBytes = new Uint8Array(current as ArrayBuffer);
          const same =
            currentBytes.length === keyBytes.length &&
            currentBytes.every((b, i) => b === keyBytes[i]);
          if (!same) {
            await existing.unsubscribe();
            existing = null;
          }
        }
      }
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes,
        }));
      const keys = subscription.toJSON().keys ?? {};
      await subscribePush({
        data: {
          parentLinkToken,
          pwaToken,
          subscription: {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: keys["p256dh"] ?? "",
              auth: keys["auth"] ?? "",
            },
          },
          userAgent: navigator.userAgent,
        },
      });
      setNotifState("on");
      // Re-read so the badge reflects what the server actually saved.
      void loadStatus(true);
      return true;
    } catch (err) {
      console.warn("Push subscription failed:", err);
      setNotifState("off");
      return false;
    }
  }

  async function enableNotifications() {
    const ok = await saveSubscription();
    if (ok) toast.success("Notifications on. You'll get gate and bus alerts on this phone.");
    else if (typeof Notification !== "undefined" && Notification.permission === "denied")
      toast.error("This phone has blocked notifications for GoGuard. Allow them in the browser settings.");
    else if (alertsNeedHomeScreen())
      toast.error("On iPhone, alerts only work from the Home Screen app. Add GoGuard to your Home Screen first, then tap Alerts.");
    else toast.error("Notifications aren't available on this browser.");
  }

  /** iPhone and iPad only allow web push inside an app added to the Home Screen. */
  function alertsNeedHomeScreen(): boolean {
    if (typeof navigator === "undefined" || typeof window === "undefined") return false;
    const ua = navigator.userAgent;
    const ios =
      /iPad|iPhone|iPod/.test(ua) ||
      (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
    if (!ios) return false;
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return !standalone;
  }

  /**
   * The ask appears on its own, the moment the app opens on this phone, instead
   * of waiting for someone to find the small Alerts button. It is one clear
   * question with two big answers.
   */
  useEffect(() => {
    if (askedAlerts.current || loading || !status) return;
    if (status.hasWebAuthn && !unlocked) return;
    if (notifState !== "off") return;
    askedAlerts.current = true;
    try {
      if (localStorage.getItem(ALERTS_ASKED_KEY) === "1") return;
    } catch {
      // Storage blocked: asking once per visit is still better than never.
    }
    setAskAlerts(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, status, notifState, unlocked]);

  function closeAlertsAsk() {
    try {
      localStorage.setItem(ALERTS_ASKED_KEY, "1");
    } catch {
      // Nothing to remember without storage.
    }
    setAskAlerts(false);
  }

  // If the parent already allowed notifications, keep the device registered
  // quietly (browsers rotate subscriptions).
  useEffect(() => {
    if (!(status?.parentLinkToken ?? status?.child.parentLinkToken)) return;
    if (!("Notification" in window)) {
      setNotifState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setNotifState("denied");
      return;
    }
    if (Notification.permission === "granted") void saveSubscription();
    else setNotifState("off");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.parentLinkToken]);

  async function unlockWithBiometrics() {
    if (!window.PublicKeyCredential) return;
    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const cred = await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: window.location.hostname,
          allowCredentials: [],
          userVerification: "required",
          timeout: 60000,
        },
      });
      if (cred) setUnlocked(true);
    } catch {
      // User cancelled or no credential registered; the locked screen stays.
    }
  }

  async function setupWebAuthn() {
    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);

      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "GoGuard", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(pwaToken),
            name: "Parent App",
            displayName: "GoGuard parent app",
          },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
            requireResidentKey: false,
          },
          timeout: 60000,
          attestation: "none",
        },
      });

      if (credential) {
        const rawId = (credential as PublicKeyCredential & { rawId: ArrayBuffer }).rawId;
        const credentialId = btoa(String.fromCharCode(...new Uint8Array(rawId)));
        await registerWebAuthn({ data: { pwaToken, credentialId } });
        toast.success("Biometric unlock enabled!");
        setShowWebAuthnPrompt(false);
      }
    } catch (err) {
      console.error("WebAuthn setup failed:", err);
      toast.error("Could not set up biometric unlock");
    }
  }

  useEffect(() => {
    if (status?.hasWebAuthn && !unlocked) void unlockWithBiometrics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.hasWebAuthn]);

  // Keep the last-active timestamp fresh so a quick tab switch does not force
  // another Face ID prompt; only inactivity longer than 30 seconds does.
  useEffect(() => {
    const touch = () => {
      try {
        localStorage.setItem("goguard_parent_last_active", String(Date.now()));
      } catch {
        // ignore
      }
    };
    touch();
    const events = ["pointerdown", "keydown", "visibilitychange", "focus"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, touch));
  }, []);

  useEffect(() => {
    if (unlocked) {
      try {
        localStorage.setItem("goguard_parent_last_active", String(Date.now()));
      } catch {
        // ignore
      }
    }
  }, [unlocked]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <GoGuardLoader className="size-8 text-primary" />
      </div>
    );
  }

  // When a biometric lock is set, the app stays locked until it is satisfied.
  if (status?.hasWebAuthn && !unlocked) {
    return (
      <div className="mx-auto max-w-md space-y-4 py-8">
        <Card>
          <CardContent className="space-y-4 pt-6 text-center">
            <h2 className="text-xl font-bold">Unlock GoGuard</h2>
            <p className="text-sm text-muted-foreground">
              Use your fingerprint or face to open your children's status.
            </p>
            <Button variant="signal" className="w-full" onClick={() => void unlockWithBiometrics()}>
              Unlock
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                window.location.href = `/parent/${pwaToken}`;
              }}
            >
              Use access code instead
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !status) {
    return (
      <div className="text-center py-12">
        <AlertCircle className="mx-auto size-12 text-destructive" />
        <h2 className="mt-4 text-xl font-semibold">Unable to load status</h2>
        <p className="mt-2 text-muted-foreground">{error}</p>
        <Button variant="outline" className="mt-4" onClick={onRefresh}>
          <RefreshCw className="mr-2 size-4" /> Try Again
        </Button>
      </div>
    );
  }

  const { children } = status;
  const child = children.find((c) => c.id === selectedId) ?? status.child;
  const terms = termsFor(child.orgType as "school" | "estate" | "corporate");
  const activityLogs = child.recentLogs.filter(
    (log) => activity === "all" || activityPhase(log) === activity,
  );

  return (
    <div className="mx-auto max-w-md space-y-4">
      {/* Always reachable: pulls the latest gate and bus state immediately and
          retries any parent email that failed, even if mail is down. */}
      <div className="flex items-center gap-2">
        <Button
          variant="signal"
          className="h-10 px-3"
          onClick={onRefresh}
          disabled={refreshing}
        >
          <RefreshCw className={cn("mr-2 size-4", refreshing && "animate-spin")} />
          {refreshing ? "Updating…" : "Refresh"}
        </Button>
        {notifState === "on" ? (
          <Badge variant="secondary" className="h-10 gap-1 px-3">
            <Bell className="size-3.5" /> Alerts on
          </Badge>
        ) : (
          <Button variant="outline" className="h-10" onClick={enableNotifications}>
            <Bell className="mr-2 size-4" /> Alerts
          </Button>
        )}
        <ParentAwayToggle
          pwaToken={pwaToken}
          childId={child.id}
          childName={child.name}
          onChanged={() => void loadStatus(true)}
        />
      </div>
      <p className="text-center text-xs text-muted-foreground">
        {lastUpdated ? `Updated ${format(lastUpdated, "h:mm:ss a")}` : "Loading…"} · this screen
        updates by itself
      </p>

      <ParentInstallGuide alertsOn={notifState === "on"} onEnableAlerts={enableNotifications} />

      {/* Asks by itself on the first open on this phone: one question, two
          big answers, so nobody has to hunt for the Alerts button. */}
      <Dialog open={askAlerts} onOpenChange={(open) => (!open ? closeAlertsAsk() : setAskAlerts(true))}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Turn on alerts on this phone?</DialogTitle>
            <DialogDescription>
              {alertsNeedHomeScreen()
                ? "On an iPhone, alerts only work from the Home Screen app. Tap Share, then Add to Home Screen, and open GoGuard from that new icon."
                : "So you know the moment your child is scanned in, picked up or dropped off. It takes one tap, and you can switch it off any time."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:flex-col">
            {!alertsNeedHomeScreen() && (
              <Button
                variant="signal"
                className="w-full"
                onClick={() => {
                  closeAlertsAsk();
                  void enableNotifications();
                }}
              >
                <Bell className="mr-2 size-4" /> Turn on alerts
              </Button>
            )}
            <Button variant="outline" className="w-full" onClick={closeAlertsAsk}>
              Not now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {notifState === "off" && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="flex items-center gap-3 pt-4">
            <Bell className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">Turn on phone alerts</p>
              <p className="text-muted-foreground">
                Get a notification the moment your child is scanned at the gate or boards the bus.
              </p>
            </div>
            <Button size="sm" variant="signal" onClick={enableNotifications}>
              Turn on
            </Button>
          </CardContent>
        </Card>
      )}
      {notifState === "unsupported" && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="pt-4 text-sm">
            <p className="font-medium">Alerts need the GoGuard app</p>
            <p className="mt-1 text-muted-foreground">
              {alertsNeedHomeScreen()
                ? "On an iPhone, save this page to your Home Screen first: tap Share, then Add to Home Screen. Open GoGuard from that icon and turn alerts on there."
                : "This browser cannot show notifications. Open GoGuard in Chrome on Android, or in Safari on iPhone from your Home Screen."}
            </p>
          </CardContent>
        </Card>
      )}
      {notifState === "denied" && (
        <Card className="border-destructive/40">
          <CardContent className="pt-4 text-sm">
            <p className="font-medium">Alerts are blocked on this phone</p>
            <p className="mt-1 text-muted-foreground">
              Open your browser settings for this site and allow notifications, then tap Alerts
              again.
            </p>
          </CardContent>
        </Card>
      )}

      <ParentTodayActions pwaToken={pwaToken} />

      {children.length > 1 && (
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold">Your Children</h3>
              <span className="text-sm text-muted-foreground">
                {children.length} children linked
              </span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {children.map((c) => (
                <Button
                  key={c.id}
                  variant={c.id === child.id ? "signal" : "outline"}
                  className="whitespace-nowrap shrink-0 flex items-center gap-2"
                  onClick={() => setSelectedId(c.id)}
                >
                  {c.photoUrl && (
                    <img loading="lazy" decoding="async" src={c.photoUrl} alt={c.name} className="size-8 rounded-full object-cover" />
                  )}
                  <span>{c.name}</span>
                  {c.usesBus && <Bus className="size-3" />}
                  {c.id === child.id && <CheckCircle2 className="size-3 text-primary" />}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Tap a name to see that child's gate and bus status.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-2xl font-bold">{child.name}</h2>
              <p className="text-sm text-muted-foreground">
                {child.class && `${terms.identifier}: ${child.class}`}
                {child.branch && ` · ${child.branch}`}
              </p>
            </div>
            {child.photoUrl && (
              <img
                src={child.photoUrl}
                alt={child.name}
                className="size-16 rounded-full object-cover border-2 border-primary/20"
              />
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className={cn("rounded-xl p-4 text-center text-lg font-semibold", getStatusColor(child.gateStatus, child.usesBus))}>
            {getStatusIcon(child.gateStatus, child.usesBus)}
            <div className="mt-1">{getStatusLabel(child.gateStatus, child.usesBus)}</div>
            {child.statusNote && <div className="mt-1 text-sm opacity-90">{child.statusNote}</div>}
            {child.statusAt && (
              <div className="mt-1 text-xs opacity-80">
                {formatDistanceToNow(new Date(child.statusAt), { addSuffix: true })}
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <h3 className="font-semibold flex items-center gap-2">
              <UserRound className="size-4" /> Last action
            </h3>
            {child.lastEvent ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-muted/50 col-span-2">
                  <p className="text-xs text-muted-foreground">What happened</p>
                  <p className="font-medium">{child.lastEvent.label}</p>
                </div>
                <div className="p-3 rounded-xl bg-muted/50">
                  <p className="text-xs text-muted-foreground">When</p>
                  <p className="font-medium">{eventTime(child.lastEvent.at)}</p>
                </div>
                <div className="p-3 rounded-xl bg-muted/50">
                  <p className="text-xs text-muted-foreground">Recorded by</p>
                  {child.lastEvent.by ? (
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {child.lastEvent.byRole && (
                        <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                          {child.lastEvent.byRole}
                        </span>
                      )}
                      <p className="truncate font-medium">{child.lastEvent.by}</p>
                    </div>
                  ) : (
                    <p className="truncate font-medium">Not recorded</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-center text-muted-foreground py-4">No gate or bus activity yet</p>
            )}
          </div>

          {child.usesBus && child.bus && (
            <>
              <Separator />
              <div className="space-y-3">
                <h3 className="font-semibold flex items-center gap-2">
                  <Bus className="size-4" /> School Bus
                </h3>
                {child.bus.bus && (
                  <Card className="bg-primary/5 border-primary/20">
                    <CardContent className="pt-4">
                      {/* Where the child is right now, so the bus section can never
                          read "on the bus" for a child still at home or in class. */}
                      {child.place && (
                        <div className="mb-3 flex items-center gap-2 rounded-xl bg-background/70 px-3 py-2 text-sm">
                          {child.place === "At home" ? (
                            <Home className="size-4 shrink-0 text-muted-foreground" />
                          ) : child.place === "In school" ? (
                            <School className="size-4 shrink-0 text-muted-foreground" />
                          ) : (
                            <Bus className="size-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className="font-semibold">{child.place}</span>
                          {child.statusAt && (
                            <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                              since {eventTime(child.statusAt)}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="font-semibold">Bus {child.bus.bus.number}</p>
                          <p className="text-sm text-muted-foreground">{child.bus.bus.route || "School route"}</p>
                        </div>
                        <Badge variant={child.bus.ride ? "default" : "secondary"}>
                          {child.bus.ride
                            ? "On Route"
                            : child.bus.lastRide
                              ? "Ride Ended"
                              : "Not Started"}
                        </Badge>
                      </div>
                      {/* The ride is over: say when and what it meant for this
                          child, so "Picking up / To school" can never look
                          like it is still happening. */}
                      {!child.bus.ride && child.bus.lastRide && (
                        <div className="mb-3 rounded-xl bg-background/70 px-3 py-2 text-sm">
                          <div className="flex items-center gap-2">
                            <Bus className="size-4 shrink-0 text-muted-foreground" />
                            <span className="font-semibold">
                              {child.bus.lastRide.direction === "to_home"
                                ? "Afternoon ride finished"
                                : "Morning ride finished"}
                            </span>
                            {child.bus.lastRide.endedAt && (
                              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                {eventTime(child.bus.lastRide.endedAt)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 pl-6 text-xs text-muted-foreground">
                            {busOutcomeText(child.bus.lastRide)}
                          </p>
                        </div>
                      )}
                      {child.bus.ride && (
                        <div className="mt-2">
                          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            <span>
                              {child.bus.ride.direction === "to_home" ? "School" : "Home"}
                            </span>
                            <span>
                              {child.bus.ride.direction === "to_home" ? "Home" : "School"}
                            </span>
                          </div>
                          <div className="relative mt-1 h-9" aria-hidden="true">
                            <div className="absolute inset-x-3 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-blue-100">
                              <div
                                className="h-full rounded-full bg-blue-600 transition-[width] duration-700 ease-out"
                                style={{ width: `${child.bus.ride.progress?.percent ?? 0}%` }}
                              />
                            </div>
                            <span className="absolute left-2 top-1/2 size-2 -translate-y-1/2 rounded-full bg-blue-600" />
                            <span className="absolute right-2 top-1/2 size-2 -translate-y-1/2 rounded-full bg-blue-600" />
                            <div className="absolute inset-x-3 top-1/2">
                              <div className="relative">
                                <div
                                  className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left] duration-700 ease-out"
                                  style={{ left: `${child.bus.ride.progress?.percent ?? 0}%` }}
                                >
                                  <Bus className="size-5 text-blue-600" />
                                </div>
                              </div>
                            </div>
                          </div>
                          <p className="mt-1 text-right text-[11px] text-muted-foreground">
                            Updated{" "}
                            <RelativeTime
                              iso={child.bus.ride.progress?.updatedAt ?? child.bus.lastSeen?.at ?? null}
                            />
                          </p>
                        </div>
                      )}
                      {child.bus.journey && (
                        <div className="space-y-2 text-sm">
                          {/* Where the ride is heading: what the driver started,
                              not a guess from the position. */}
                          <div className="rounded-xl bg-background/70 px-3 py-2">
                            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
                              <span className="text-primary">
                                {child.bus.journey.phase === "picking_up" ? "Picking up" : "Dropping off"}
                              </span>
                              <span className="h-px flex-1 bg-primary/30" />
                              <span className="text-muted-foreground">
                                {child.bus.journey.direction === "to_school" ? "To school" : "To drop-off points"}
                              </span>
                            </div>
                          </div>
                          {child.bus.lastSeen && (
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <MapPin className="size-4 shrink-0" />
                              <span className="truncate">{child.bus.lastSeen.place}</span>
                              {child.bus.lastSeen.at && (
                                <span className="ml-auto shrink-0 text-xs">
                                  {formatDistanceToNow(new Date(child.bus.lastSeen.at), {
                                    addSuffix: true,
                                  })}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {(child.bus.bus.driverPhone || child.bus.bus.attendantPhone) && (
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          {child.bus.bus.driverPhone && (
                            <Button asChild variant="outline" size="sm">
                              <a href={`tel:${child.bus.bus.driverPhone.replace(/[^+0-9]/g, "")}`}>
                                <Phone className="mr-1 size-4" /> Call driver
                              </a>
                            </Button>
                          )}
                          {child.bus.bus.attendantPhone && (
                            <Button asChild variant="outline" size="sm">
                              <a
                                href={`tel:${child.bus.bus.attendantPhone.replace(/[^+0-9]/g, "")}`}
                              >
                                <Phone className="mr-1 size-4" /> Call attendant
                              </a>
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </>
          )}

          {child.emergencyPhone && (
            <>
              <Separator />
              <div className="space-y-1">
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => window.open(`tel:${child.emergencyPhone}`)}
                >
                  <Phone className="mr-2 size-4" /> Call school
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  For emergencies only.
                </p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {showWebAuthnPrompt && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="pt-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10">
                <Smartphone className="size-5 text-primary" />
              </div>
              <div className="flex-1">
                <h4 className="font-semibold">Quick access with Face ID / Touch ID</h4>
                <p className="mt-1 text-sm text-muted-foreground">
                  Set up biometric unlock so you don't need to enter the code next time.
                </p>
                <Button variant="signal" className="mt-3 w-full" onClick={setupWebAuthn}>
                  Enable Biometric Unlock
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Everything that already happened, kept at the bottom so the live
          status stays the first thing a parent sees. */}
      <Card>
        <CardContent className="pt-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">Recent activity</h3>
            <span className="text-sm text-muted-foreground">Last 5 days</span>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
            {(
              [
                ["all", "All"],
                ["drop", "Drop off"],
                ["pickup", "Pick up"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActivity(id)}
                aria-pressed={activity === id}
                className={cn(
                  "rounded-lg py-1.5 text-xs font-medium transition",
                  activity === id
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {activityLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {child.recentLogs.length === 0
                ? "No recent activity for this child."
                : activity === "drop"
                  ? "No drop-offs in the last 5 days."
                  : "No pick-ups in the last 5 days."}
            </p>
          ) : (
            <ul className="space-y-2">
              {activityLogs.map((log, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{log.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(log.at), "EEE d MMM, h:mm a")}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {typeof navigator !== "undefined" && !navigator.onLine && (
        <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
          <WifiOff className="size-3" /> Showing the last update while offline
        </p>
      )}
    </div>
  );
}

/** A scan from an earlier day must never read like it happened today. */
function activityPhase(log: { type: string; label: string }): "drop" | "pickup" {
  if (log.type === "gate_in" || log.type === "bus_board") return "drop";
  if (log.type === "gate_out") return "pickup";
  return /at home/i.test(log.label) ? "pickup" : "drop";
}

function eventTime(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  return format(at, sameDay ? "h:mm a" : "EEE d MMM, h:mm a");
}

/** A calm sentence for a finished ride: where the child ended up, or a missed tap. */
function busOutcomeText(ride: {
  direction: string;
  outcome?: "dropped_home" | "dropped_school" | "not_recorded" | "not_on_bus";
  outcomeAt?: string | null;
}): string {
  switch (ride.outcome) {
    case "dropped_home":
      return ride.outcomeAt
        ? `Dropped off at home at ${eventTime(ride.outcomeAt)}.`
        : "Dropped off at home.";
    case "dropped_school":
      return ride.outcomeAt
        ? `Dropped off at school at ${eventTime(ride.outcomeAt)}.`
        : "Dropped off at school.";
    case "not_recorded":
      return "Ride ended before drop-off was recorded. The school can confirm.";
    case "not_on_bus":
      return "Your child wasn't on this ride.";
    default:
      return "Ride ended.";
  }
}

/** "just now" / "3 minutes ago", refreshed while the screen stays open. */
function RelativeTime({ iso }: { iso: string | null }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!iso) return <>just now</>;
  return <>{formatDistanceToNow(new Date(iso), { addSuffix: true })}</>;
}

function getStatusColor(gateStatus: string, usesBus: boolean): string {
  switch (gateStatus) {
    case "in_school":
      return "bg-green-100 text-green-800";
    case "picked_up":
      return "bg-blue-100 text-blue-800";
    case "dropped_off":
      return "bg-blue-100 text-blue-800";
    case "on_bus":
      return "bg-purple-100 text-purple-800";
    case "awaiting_bus":
      return "bg-amber-100 text-amber-800";
    case "ride_ended":
      return "bg-slate-100 text-slate-700";
    default:
      return "bg-gray-100 text-gray-700";
  }
}

function getStatusIcon(gateStatus: string, usesBus: boolean) {
  switch (gateStatus) {
    case "in_school":
      return <CheckCircle2 className="mx-auto size-8" />;
    case "picked_up":
      return <UserRound className="mx-auto size-8" />;
    case "dropped_off":
      return <UserRound className="mx-auto size-8" />;
    case "on_bus":
      return <Bus className="mx-auto size-8" />;
    case "awaiting_bus":
      return <Clock className="mx-auto size-8" />;
    case "ride_ended":
      return <Bus className="mx-auto size-8" />;
    default:
      return <Clock className="mx-auto size-8" />;
  }
}

function getStatusLabel(gateStatus: string, usesBus: boolean): string {
  switch (gateStatus) {
    case "in_school":
      return "In School";
    case "picked_up":
      return "Picked Up";
    case "dropped_off":
      return usesBus ? "Dropped Off" : "Left School";
    case "on_bus":
      return usesBus ? "On the Bus" : "In Transit";
    case "awaiting_bus":
      return usesBus ? "Awaiting Pickup" : "In Transit";
    case "ride_ended":
      return "Ride Ended";
    default:
      return "No activity yet today";
  }
}
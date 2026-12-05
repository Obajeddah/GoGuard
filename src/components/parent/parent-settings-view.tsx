import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";
import { format } from "date-fns";
import {
  Bell,
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Lock,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  createPickupPass,
  removeParentWebAuthn,
  revokeParentDevice,
  revokePickupPass,
  setParentAlertPreferences,
  verifyPickupSelfie,
} from "@/lib/parent-app.functions";
import { registerParentWebAuthn } from "@/lib/parent-pwa.functions";
import { ParentPassCardSection } from "@/components/parent/pass-card-settings";
import { GuardianInviteCard } from "@/components/parent/guardian-invite";
import { parentDeviceId } from "@/lib/parent-device";
import { useParentHub } from "@/hooks/use-parent-hub";
import {
  clearParentPin,
  hasParentPin,
  saveParentPin,
} from "@/lib/parent-pin";
import { PICKUP_TTL_MINUTES, pickupPassCountdown } from "@/lib/pickup-pass";
import { resizeImageToDataUrl } from "@/lib/image";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_ALERT_PREFS, type AlertPrefs } from "@/lib/alert-prefs";
import { cn } from "@/lib/utils";

const stateLabel: Record<string, string> = {
  active: "Ready to use",
  awaiting_selfie: "Waiting for the collector's selfie",
  selfie_ready: "Selfie received, waiting for you",
  rejected: "Photo rejected, ask them to send again",
  expired: "Expired",
  used: "Used",
  revoked: "Cancelled",
};

/** How a stranger at the gate knows this child. */
const COLLECTOR_RELATIONSHIPS = [
  "Aunt",
  "Uncle",
  "Grandparent",
  "Nanny",
  "Driver",
  "Neighbour",
  "Family friend",
  "Other",
];

export function ParentSettingsView({ pwaToken }: { pwaToken: string }) {
  const hub = useParentHub(pwaToken);
  const queryClient = useQueryClient();
  const removeBiometric = useServerFn(removeParentWebAuthn);
  const registerBiometric = useServerFn(registerParentWebAuthn);
  const createPass = useServerFn(createPickupPass);
  const verifySelfie = useServerFn(verifyPickupSelfie);
  const revokePass = useServerFn(revokePickupPass);
  const revokeDevice = useServerFn(revokeParentDevice);
  const saveAlerts = useServerFn(setParentAlertPreferences);

  const [pinSet, setPinSet] = useState(false);
  const [pinForm, setPinForm] = useState(false);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);

  const [passChild, setPassChild] = useState<string>("");
  const [collector, setCollector] = useState("");
  const [collectorRel, setCollectorRel] = useState("");
  const [collectorPhone, setCollectorPhone] = useState("");
  const [ttl, setTtl] = useState<number>(60);
  const [photo, setPhoto] = useState<string | null>(null);
  const [wantSelfie, setWantSelfie] = useState(true);
  const [passBusy, setPassBusy] = useState(false);
  const [busyPass, setBusyPass] = useState<string | null>(null);
  const [myDeviceId] = useState(() => parentDeviceId());
  const [now, setNow] = useState(() => new Date());
  const [alerts, setAlerts] = useState<AlertPrefs>(DEFAULT_ALERT_PREFS);
  const [savingAlert, setSavingAlert] = useState<keyof AlertPrefs | null>(null);

  useEffect(() => setPinSet(hasParentPin()), []);
  useEffect(() => {
    if (hub.data?.alerts) setAlerts(hub.data.alerts);
  }, [hub.data?.alerts]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const children = hub.data?.children ?? [];
  const selectedChild = children.find((c) => c.id === passChild) ?? children[0];
  const passes = selectedChild?.passes ?? [];
  const devices = hub.data?.devices ?? [];
  const me = devices.find((d) => d.deviceId === myDeviceId) ?? null;
  const allPasses = useMemo(() => children.flatMap((c) => c.passes.map((p) => ({ ...p, child: c }))), [children]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
  }

  async function toggleAlert(key: keyof AlertPrefs) {
    if (savingAlert) return;
    const previous = alerts;
    const next = { ...alerts, [key]: !alerts[key] };
    setAlerts(next);
    setSavingAlert(key);
    try {
      const res = await saveAlerts({
        data: {
          pwaToken,
          busApproaching: next.busApproaching,
          rideUpdates: next.rideUpdates,
          gateScans: next.gateScans,
        },
      });
      setAlerts(res.alerts);
      void refresh();
    } catch {
      setAlerts(previous);
      toast.error("Could not save that alert choice. Try again.");
    } finally {
      setSavingAlert(null);
    }
  }

  async function enableBiometric() {
    if (!window.PublicKeyCredential) {
      toast.error("This phone can't use a fingerprint or face lock.");
      return;
    }
    setBioBusy(true);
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
      if (!credential) return;
      const rawId = (credential as PublicKeyCredential & { rawId: ArrayBuffer }).rawId;
      const credentialId = btoa(String.fromCharCode(...new Uint8Array(rawId)));
      await registerBiometric({ data: { pwaToken, credentialId } });
      toast.success("Face or fingerprint unlock is on for this phone.");
      await refresh();
    } catch {
      toast.error("The phone didn't finish setting up biometric unlock.");
    } finally {
      setBioBusy(false);
    }
  }

  async function disableBiometric() {
    setBioBusy(true);
    try {
      await removeBiometric({ data: { pwaToken } });
      toast.success("Biometric unlock is off. Your access link still works.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBioBusy(false);
    }
  }

  async function savePin() {
    if (!/^\d{4,6}$/.test(pin)) {
      toast.error("Choose a PIN of 4 to 6 digits.");
      return;
    }
    if (pin !== pin2) {
      toast.error("The two PINs don't match.");
      return;
    }
    setPinBusy(true);
    try {
      await saveParentPin(pin);
      setPinSet(true);
      setPinForm(false);
      setPin("");
      setPin2("");
      toast.success("PIN lock is on for this phone.");
    } finally {
      setPinBusy(false);
    }
  }

  function removePin() {
    clearParentPin();
    setPinSet(false);
    toast.success("PIN lock removed from this phone.");
  }

  async function makePass() {
    if (!selectedChild) return;
    if (collector.trim().length < 2) {
      toast.error("Add the name of the person collecting.");
      return;
    }
    if (!collectorRel) {
      toast.error("Choose how they know your child.");
      return;
    }
    if (collectorPhone.replace(/\D/g, "").length < 7) {
      toast.error("Add their phone number, so the guard can call them.");
      return;
    }
    if (!photo) {
      toast.error("Add their photo. The guard checks the face before releasing your child.");
      return;
    }
    setPassBusy(true);
    try {
      const res = await createPass({
        data: {
          pwaToken,
          memberId: selectedChild.id,
          name: collector.trim(),
          relationship: collectorRel,
          phone: collectorPhone.trim(),
          ttlMinutes: ttl,
          photo,
          requestSelfie: wantSelfie,
        },
      });
      toast.success(
        wantSelfie
          ? "Pass created. Send them the selfie link, then approve their photo."
          : "One-time pass ready. It stops working when the timer ends.",
      );
      if (res.selfieToken) {
        const link = `${window.location.origin}/pickup-selfie/${res.passId}?t=${res.selfieToken}`;
        try {
          await navigator.clipboard.writeText(link);
          toast.message("Selfie link copied. Send it to the collector on WhatsApp.");
        } catch {
          // the link is also shown on the pass card below
        }
      }
      setCollector("");
      setCollectorRel("");
      setCollectorPhone("");
      setPhoto(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The pass couldn't be created.");
    } finally {
      setPassBusy(false);
    }
  }

  async function decide(passId: string, approve: boolean) {
    setBusyPass(passId);
    try {
      await verifySelfie({ data: { pwaToken, passId, approve } });
      toast.success(approve ? "Approved. The pass works until it expires." : "Rejected. Ask for a new selfie.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusyPass(null);
    }
  }

  async function cancelPass(passId: string) {
    setBusyPass(passId);
    try {
      await revokePass({ data: { pwaToken, passId } });
      toast.success("Pass cancelled. That QR stops working now.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusyPass(null);
    }
  }

  async function removeDevice(id: string) {
    setBusyPass(id);
    try {
      await revokeDevice({ data: { pwaToken, deviceId: id, requesterDeviceId: myDeviceId } });
      toast.success("That phone is off the account. It will stop getting alerts.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusyPass(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Your login, the people allowed to collect your children, and this family's devices.
        </p>
      </div>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Lock className="size-4" /> Login and lock
          </h2>
          <div className="flex items-start justify-between gap-3 rounded-xl bg-muted/60 p-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Fingerprint className="size-4" /> Face or fingerprint
              </p>
              <p className="text-xs text-muted-foreground">
                {hub.data?.hasWebAuthn
                  ? "On for this phone."
                  : "Ask for your fingerprint or face when the app opens."}
              </p>
            </div>
            <Button
              size="sm"
              variant={hub.data?.hasWebAuthn ? "outline" : "signal"}
              disabled={bioBusy}
              onClick={() => void (hub.data?.hasWebAuthn ? disableBiometric() : enableBiometric())}
            >
              {bioBusy ? <GoGuardLoader /> : hub.data?.hasWebAuthn ? "Turn off" : "Turn on"}
            </Button>
          </div>

          <div className="rounded-xl bg-muted/60 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <KeyRound className="size-4" /> App PIN
                </p>
                <p className="text-xs text-muted-foreground">
                  {pinSet ? "A PIN is set on this phone." : "A 4 to 6 digit PIN for this phone only."}
                </p>
              </div>
              <Button
                size="sm"
                variant={pinSet ? "outline" : "signal"}
                onClick={() => setPinForm((v) => !v)}
              >
                {pinSet ? "Change" : "Set PIN"}
              </Button>
            </div>
            {pinForm && (
              <div className="mt-3 space-y-2">
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                  placeholder="New PIN"
                />
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pin2}
                  onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))}
                  placeholder="Type it again"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setPinForm(false)}>
                    Cancel
                  </Button>
                  <Button variant="signal" size="sm" disabled={pinBusy} onClick={() => void savePin()}>
                    Save PIN
                  </Button>
                </div>
              </div>
            )}
            {pinSet && !pinForm && (
              <Button size="sm" variant="ghost" className="mt-2 px-0 text-destructive" onClick={removePin}>
                Remove PIN from this phone
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Users className="size-4" /> Guardians and passes
          </h2>

          {children.map((child) => (
            <div key={child.id} className="rounded-xl bg-muted/50 p-3">
              <p className="text-sm font-semibold">{child.name}</p>
              {child.guardians.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">No guardians registered yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {child.guardians.map((g) => (
                    <li key={g.id} className="flex items-center gap-2">
                      {g.photoUrl ? (
                        <img loading="lazy" decoding="async" src={g.photoUrl} alt={g.name} className="size-8 rounded-full object-cover" />
                      ) : (
                        <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                          <Users className="size-4 text-muted-foreground" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{g.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{g.relationship}</p>
                      </div>
                      <a
                        href={`/pass/${g.hash}`}
                        className="shrink-0 text-xs font-medium underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        View pass
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <ParentPassCardSection pwaToken={pwaToken} />

      <GuardianInviteCard pwaToken={pwaToken} />

      <Card>
        <CardContent className="space-y-3 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <QrCode className="size-4" /> One-time pick-up pass
          </h2>
          <p className="text-sm text-muted-foreground">
            (May require school to call you)
          </p>

          {children.length > 1 && (
            <select
              value={selectedChild?.id ?? ""}
              onChange={(e) => setPassChild(e.target.value)}
              className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
              aria-label="Which child"
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  For {c.name}
                </option>
              ))}
            </select>
          )}

          <Input
            value={collector}
            onChange={(e) => setCollector(e.target.value)}
            maxLength={60}
            placeholder="Who is collecting? Full name"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={collectorRel}
              onChange={(e) => setCollectorRel(e.target.value)}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
              aria-label="How they know your child"
            >
              <option value="">Relationship</option>
              {COLLECTOR_RELATIONSHIPS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <Input
              type="tel"
              value={collectorPhone}
              onChange={(e) => setCollectorPhone(e.target.value)}
              maxLength={20}
              placeholder="Their phone"
              aria-label="Collector phone number"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={ttl}
              onChange={(e) => setTtl(Number(e.target.value))}
              className="rounded-xl border bg-background px-3 py-2 text-sm"
              aria-label="How long the pass works"
            >
              {PICKUP_TTL_MINUTES.map((m) => (
                <option key={m} value={m}>
                  Works for {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}
                </option>
              ))}
            </select>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-sm">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    setPhoto(await resizeImageToDataUrl(file, 640));
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "That photo couldn't be read.");
                  }
                }}
              />
              {photo ? "Photo ready" : "Add their photo (needed)"}
            </label>          </div>
          {photo && (
            <img loading="lazy" decoding="async" src={photo} alt="Collector" className="size-20 rounded-2xl object-cover" />
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={wantSelfie}
              onChange={(e) => setWantSelfie(e.target.checked)}
              className="mt-1"
            />
            <span>
              Send a selfie link
              <span className="block text-xs text-muted-foreground">
                They take a photo on their own phone. You approve it here before the pass works.
              </span>
            </span>
          </label>
          <Button variant="signal" className="w-full" disabled={passBusy} onClick={() => void makePass()}>
            {passBusy ? <GoGuardLoader /> : <QrCode />} Create one-time pass
          </Button>

          {allPasses.length > 0 && (
            <div className="space-y-3 pt-2">
              {allPasses.map((p) => (
                <div key={p.id} className="rounded-2xl border bg-background p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {p.name}
                        {p.relationship ? (
                          <span className="font-normal text-muted-foreground"> · {p.relationship}</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        For {p.child.name} · {pickupPassCountdown(p.expiresAt, now)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        p.state === "active"
                          ? "bg-green-100 text-green-800"
                          : p.state === "selfie_ready"
                            ? "bg-signal/25 text-foreground"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {stateLabel[p.state] ?? p.state}
                    </span>
                  </div>

                  {p.state === "selfie_ready" && p.selfieUrl && (
                    <div className="mt-2 rounded-xl bg-muted/60 p-2">
                      <img
                        src={p.selfieUrl}
                        alt={`${p.name}'s selfie`}
                        className="mx-auto size-32 rounded-xl object-cover"
                      />
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busyPass === p.id}
                          onClick={() => void decide(p.id, false)}
                        >
                          <X /> Not them
                        </Button>
                        <Button
                          size="sm"
                          variant="signal"
                          disabled={busyPass === p.id}
                          onClick={() => void decide(p.id, true)}
                        >
                          <Check /> Approve
                        </Button>
                      </div>
                    </div>
                  )}

                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium underline">
                      Show the QR code
                    </summary>
                    <div className="mt-2 flex flex-col items-center">
                      <div className="rounded-xl bg-white p-2">
                        <QRCodeSVG value={p.hash} size={144} level="M" marginSize={1} />
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Ends {format(new Date(p.expiresAt), "h:mm a")}
                      </p>
                    </div>
                  </details>

                  {p.selfieToken && (p.state === "awaiting_selfie" || p.state === "rejected") && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2 w-full"
                      onClick={async () => {
                        const link = `${window.location.origin}/pickup-selfie/${p.id}?t=${p.selfieToken}`;
                        try {
                          await navigator.clipboard.writeText(link);
                          toast.success("Selfie link copied. Send it to the collector.");
                        } catch {
                          toast.error("Couldn't copy. Ask them to open the pass link again.");
                        }
                      }}
                    >
                      <Copy /> Copy selfie link
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-1 w-full text-destructive"
                    disabled={busyPass === p.id}
                    onClick={() => void cancelPass(p.id)}
                  >
                    <Trash2 /> Cancel this pass
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Smartphone className="size-4" /> Phones on this account
          </h2>
          {devices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No phone is saved yet. This one is added the next time the app opens.
            </p>
          ) : (
            <>
              <ul className="space-y-2">
                {devices.map((d) => {
                  const isMe = d.deviceId === myDeviceId;
                  return (
                    <li key={d.id} className="flex items-center gap-2 rounded-xl bg-muted/60 p-3">
                      <Smartphone className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {d.label}
                          <span className="ml-1.5 rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">
                            {d.owner ? "first phone" : isMe ? "this phone" : "joined"}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Added {format(new Date(d.joinedAt), "d MMM")}
                          {d.by === "invite" ? " · joined with a code" : ""}
                        </p>
                      </div>
                      {me?.owner && !d.owner && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyPass === d.id}
                          onClick={() => void removeDevice(d.id)}
                        >
                          Remove
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-muted-foreground">
                {me?.owner
                  ? "Only this first phone can remove a device."
                  : "Only the first phone on this account can remove a device."}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Bell className="size-4" /> Alerts
          </h2>
          <p className="text-sm text-muted-foreground">
            Choose what this account hears about. The choice applies to every phone on the account.
          </p>
          {(
            [
              {
                key: "busApproaching",
                title: "Bus is approaching",
                hint: "A heads-up when the bus is near your stop, before pickup or drop-off.",
              },
              {
                key: "rideUpdates",
                title: "Boarding and drop-off",
                hint: "When your child boards, is dropped off, or the ride starts.",
              },
              {
                key: "gateScans",
                title: "Gate check-in and pick-up",
                hint: "When your child is scanned in or collected at the gate.",
              },
            ] as const
          ).map((row) => (
            <div key={row.key} className="flex items-start gap-3 rounded-xl bg-muted/60 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{row.title}</p>
                <p className="text-xs text-muted-foreground">{row.hint}</p>
              </div>
              <Switch
                checked={alerts[row.key]}
                disabled={savingAlert !== null}
                onCheckedChange={() => void toggleAlert(row.key)}
                aria-label={row.title}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 pt-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-4" /> Privacy
          </h2>
          <p className="text-sm text-muted-foreground">
            Only your school sees your children's records. Photos and passes are private and opened with
            a short-lived link. Alerts go only to the phones listed above, and you can revoke any of them.
          </p>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium underline">Read the full policy</summary>
            <div className="mt-2 space-y-2 text-muted-foreground">
              <p>
                GoGuard holds your name, phone and email as given at registration, your children's name,
                class and photo, and the guardians you allowed to collect them. The school office uses
                this to run the gate and the school bus.
              </p>
              <p>
                Every gate scan, bus boarding and pick-up is recorded with the time and the person
                involved, so the school can show what happened. Those records stay with the school.
              </p>
              <p>
                One-time passes carry only the collector's name and photo, and stop working when the
                timer ends or after one pick-up. You can cancel any pass at any time.
              </p>
              <p>
                This phone keeps your access link so the app opens without a code. A PIN or biometric
                lock is stored on this phone only. Revoking a device stops its alerts immediately.
              </p>
              <p>
                You can ask the school office to correct or remove your details at any time; they hold
                the record. GoGuard does not sell data or share it with other schools.
              </p>
            </div>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}

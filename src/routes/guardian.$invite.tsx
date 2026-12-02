import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import {
  claimGuardianInvite,
  getGuardianInvite,
  requestGuardianJoinCode,
} from "@/lib/parent-app.functions";
import { parentDeviceId, parentDeviceName } from "@/lib/parent-device";
import { GateMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/guardian/$invite")({
  head: () => ({
    meta: [
      { title: "Join on GoGuard" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#1d3a30" },
    ],
  }),
  component: GuardianJoinPage,
});

/**
 * The guardian's side. A link alone gets them nothing: they ask for a code, it
 * appears in the parent's app, and only the two digits let this phone in.
 */
function GuardianJoinPage() {
  const { invite } = Route.useParams();
  const lookup = useServerFn(getGuardianInvite);
  const requestCode = useServerFn(requestGuardianJoinCode);
  const claim = useServerFn(claimGuardianInvite);

  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);

  const query = useQuery({
    queryKey: ["guardian-invite", invite],
    queryFn: () => lookup({ data: { token: invite } }),
    retry: false,
  });

  async function onAsk() {
    setBusy(true);
    try {
      await requestCode({ data: { token: invite } });
      setAsked(true);
      toast.success("Code asked for. The parent's app shows it now.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work. Ask the parent again.");
    } finally {
      setBusy(false);
    }
  }

  async function onJoin() {
    if (!/^\d{2}$/.test(code)) {
      toast.error("Type the two digits.");
      return;
    }
    setJoining(true);
    try {
      const res = await claim({
        data: {
          token: invite,
          code,
          deviceId: parentDeviceId(),
          label: parentDeviceName(),
          userAgent: navigator.userAgent,
        },
      });
      try {
        const match = res.pwaUrl.match(/\/parent\/app\/([a-f0-9]{64})/i);
        if (match?.[1]) localStorage.setItem("goguard_parent_token", match[1]);
      } catch {
        // The link still opens the family app.
      }
      toast.success("You're in. Opening your children now.");
      window.location.href = res.pwaUrl;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That code didn't work.");
    } finally {
      setJoining(false);
    }
  }

  const data = query.data;
  const ended = query.isError;
  const used = data?.state === "claimed";

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-gradient-ink px-4 pb-8 pt-6 text-ink-foreground">
        <div className="mx-auto max-w-sm">
          <div className="flex items-center gap-2.5">
            <GateMark className="size-7" />
            <div className="leading-tight">
              <p className="font-display font-semibold">{data?.orgName ?? "GoGuard"}</p>
              <p className="text-xs text-ink-muted">Secured by GoGuard</p>
            </div>
          </div>
          <h1 className="mt-5 text-2xl font-extrabold leading-tight">Join this family</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            See{" "}
            {data?.childNames.length
              ? data.childNames.length === 1
                ? data.childNames[0]
                : `${data.childNames.slice(0, -1).join(", ")} and ${data.childNames[data.childNames.length - 1]}`
              : "the children"}{" "}
            at the gate and on the bus, on your own phone.
          </p>
        </div>
      </header>

      <main className="mx-auto -mt-4 max-w-sm space-y-4 px-4 pb-16">
        {query.isLoading ? (
          <div className="flex justify-center py-10">
            <GoGuardLoader className="size-6 text-primary" />
          </div>
        ) : ended || !data ? (
          <Card>
            <CardContent className="space-y-2 pt-5 text-center">
              <h2 className="font-semibold">This link has ended</h2>
              <p className="text-sm text-muted-foreground">
                Ask the parent to send you a new one from the app.
              </p>
            </CardContent>
          </Card>
        ) : used ? (
          <Card>
            <CardContent className="space-y-2 pt-5 text-center">
              <CheckCircle2 className="mx-auto size-8 text-primary" />
              <h2 className="font-semibold">This link has been used</h2>
              <p className="text-sm text-muted-foreground">
                One link, one phone. Ask the parent for a fresh link.
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardContent className="space-y-3 pt-5">
                <h2 className="flex items-center gap-2 font-semibold">
                  <KeyRound className="size-4" /> Two digits
                </h2>
                <p className="text-sm text-muted-foreground">
                  Ask for a code, then type the two digits that appear in the parent's app. It lasts
                  five minutes.
                </p>
                {!asked ? (
                  <Button variant="signal" className="w-full" disabled={busy} onClick={() => void onAsk()}>
                    {busy ? <GoGuardLoader /> : <KeyRound />} Ask for a code
                  </Button>
                ) : (
                  <div className="space-y-2">
                    <Input
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 2))}
                      inputMode="numeric"
                      maxLength={2}
                      placeholder="00"
                      aria-label="Two digit code"
                      className="h-14 text-center font-mono text-3xl tracking-[0.4em]"
                    />
                    <Button
                      variant="signal"
                      className="w-full"
                      disabled={joining || code.length !== 2}
                      onClick={() => void onJoin()}
                    >
                      {joining ? <GoGuardLoader /> : <ShieldCheck />} Join with
                      this code
                    </Button>
                    <button
                      type="button"
                      className="w-full text-center text-xs text-muted-foreground underline"
                      onClick={() => void onAsk()}
                    >
                      Code didn't show? Ask again
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
            <p className="text-center text-xs text-muted-foreground">
              Your phone is added to the family's devices, so the parent knows what joined. Only the
              parent's first phone can remove devices.
            </p>
          </>
        )}
      </main>
    </div>
  );
}

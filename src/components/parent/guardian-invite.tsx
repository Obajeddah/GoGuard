import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Share2, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { createGuardianInvite } from "@/lib/parent-app.functions";
import { useParentHub } from "@/hooks/use-parent-hub";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Share the family app with another guardian. The guardian opens the link on
 * their own phone, asks for a code, and the two digits show up right here. That
 * way a link on its own is never enough to see the children.
 */
export function GuardianInviteCard({ pwaToken }: { pwaToken: string }) {
  const hub = useParentHub(pwaToken);
  const create = useServerFn(createGuardianInvite);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const invites = hub.data?.invites ?? [];
  const open = invites.find((i) => i.state === "open") ?? null;
  const claimed = invites.find((i) => i.state === "claimed") ?? null;
  const children = (hub.data?.children ?? []).map((c) => c.name);
  const link =
    open && typeof window !== "undefined" ? `${window.location.origin}/guardian/${open.token}` : null;

  // The code is typed on another phone, so this card keeps looking for it.
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      void queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
    }, 10_000);
    return () => clearInterval(timer);
  }, [open, pwaToken, queryClient]);

  async function makeLink() {
    setBusy(true);
    try {
      const res = await create({ data: { pwaToken } });
      await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
      const url = `${window.location.origin}/guardian/${res.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied. Send it to the guardian on WhatsApp.");
      } catch {
        toast.success("Link ready. Send it to the guardian.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy. Hold the link to copy it.");
    }
  }

  const minutesLeft = open?.codeExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(open.codeExpiresAt) - now) / 60_000))
    : 0;
  const message = `Open this link to follow ${children.join(" and ") || "our children"} on GoGuard. Ask for a 2-digit code, then type the code that shows in my app: ${link ?? ""}`;

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <UserPlus className="size-4" /> Invite a guardian
        </h2>
        <p className="text-sm text-muted-foreground">
          Send another guardian the app. They join on their own phone with a 2-digit code you see
          here.
        </p>

        {!open ? (
          <Button variant="signal" className="w-full" disabled={busy} onClick={() => void makeLink()}>
            {busy ? <GoGuardLoader /> : <UserPlus />} Create invite link
          </Button>
        ) : (
          <div className="space-y-3">
            <p className="break-all rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              {link}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => void copy()}>
                <Copy /> Copy link
              </Button>
              <Button asChild variant="signal">
                <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                  <Share2 /> WhatsApp
                </a>
              </Button>
            </div>

            {open.code ? (
              <div className="rounded-xl border border-signal/40 bg-signal/10 p-3 text-center">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Their code
                </p>
                <p className="mt-1 font-mono text-3xl font-bold tracking-[0.3em]">{open.code}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {minutesLeft > 0 ? `Waiting for them to type it. ${minutesLeft} min left.` : "Lapsed. They can ask for a new one."}
                </p>
              </div>
            ) : (
              <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                When they open the link and ask for a code, the two digits appear here.
              </p>
            )}

            <button
              type="button"
              className="w-full text-center text-xs text-muted-foreground underline"
              onClick={() => void makeLink()}
            >
              Make a fresh link
            </button>
          </div>
        )}

        {claimed?.claimedDeviceLabel && (
          <p className="text-xs text-muted-foreground">
            {claimed.claimedDeviceLabel} joined this family's app. Only the first phone can remove
            devices.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

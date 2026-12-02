import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { CreditCard, Mail, Printer, UserRound } from "lucide-react";
import { toast } from "sonner";

import { requestPhysicalCard } from "@/lib/parent-app.functions";
import { useParentHub } from "@/hooks/use-parent-hub";
import { naira } from "@/lib/pickup-pass";
import { PassCardVisual } from "@/components/pass-card-visual";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * The GoGuard Pass, kept in Settings: what the card looks like, and the way a
 * guardian who has no phone (or cannot always carry one) asks the school for a
 * physical card. A card belongs to one registered guardian, because the gate
 * checks the face on it; the school sets the price and does the printing.
 */
export function ParentPassCardSection({ pwaToken }: { pwaToken: string }) {
  const hub = useParentHub(pwaToken);
  const request = useServerFn(requestPhysicalCard);
  const queryClient = useQueryClient();
  const [childId, setChildId] = useState<string>("");
  const [guardianId, setGuardianId] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const children = hub.data?.children ?? [];
  const child = children.find((c) => c.id === childId) ?? children[0] ?? null;
  // One-time pick-up codes are never printed as a card: only a guardian the
  // school registered, with a face on record, can hold one.
  const guardians = (child?.guardians ?? []).filter((g) => !g.oneTime);
  const guardian =
    guardians.find((g) => g.id === guardianId) ??
    guardians.find((g) => !!g.photoUrl) ??
    guardians[0] ??
    null;
  const price = hub.data?.cardPrice ?? null;
  const card =
    child?.cardRequests.find((r) => r.guardianId === guardian?.id) ?? null;

  async function onRequest() {
    if (!child || !guardian || !price) return;
    setBusy(true);
    try {
      await request({ data: { pwaToken, memberId: child.id, guardianId: guardian.id } });
      toast.success(
        `Request sent for ${guardian.name}. The school will print the card at ${naira(price)} and hand it to you.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <CreditCard className="size-4" /> GoGuard Pass
          </h2>
          {price && !card && (
            <span className="shrink-0 rounded-full bg-signal/25 px-2 py-0.5 text-[11px] font-semibold">
              Physical card {naira(price)}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          If a guardian has no phone, or cannot always carry one, request a physical card from the
          school. The card carries that guardian's face, so the gate checks the card and keeps the
          record.
        </p>

        {children.length > 1 && (
          <select
            value={child?.id ?? ""}
            onChange={(e) => setChildId(e.target.value)}
            className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
            aria-label="Which child this card is for"
          >
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                For {c.name}
              </option>
            ))}
          </select>
        )}

        {guardians.length > 0 && (
          <div className="space-y-1">
            <label
              htmlFor="pass-card-guardian"
              className="text-xs font-medium text-muted-foreground"
            >
              Whose card is it?
            </label>
            <select
              id="pass-card-guardian"
              value={guardian?.id ?? ""}
              onChange={(e) => setGuardianId(e.target.value)}
              className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
            >
              {guardians.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.relationship}
                  {g.photoUrl ? "" : " · no photo yet"}
                </option>
              ))}
            </select>
          </div>
        )}

        <PassCardVisual
          orgName={hub.data?.orgName ?? null}
          child={child}
          guardian={guardian}
          label={
            card ? (card.status === "printed" ? "Your card" : "Requested card") : "Sample card"
          }
        />

        {!guardian ? (
          <p className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
            No guardian is registered for this child yet. The school office adds guardians and their
            photos.
          </p>
        ) : !guardian.photoUrl ? (
          <p className="rounded-xl bg-signal/15 p-3 text-xs">
            <UserRound className="mr-1 inline size-3.5" />
            The school needs a face photo of {guardian.name} before it can print a card. Ask the
            office to add one.
          </p>
        ) : card ? (
          <div className="space-y-2 rounded-xl bg-muted/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                {card.status === "printed" ? (
                  <Printer className="size-4" />
                ) : (
                  <Mail className="size-4" />
                )}
                {card.status === "printed" ? "Ready at the office" : "Request sent"}
              </p>
              <Badge variant={card.status === "printed" ? "default" : "secondary"}>
                {naira(card.price)}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {card.status === "printed"
                ? `Your school has printed ${guardian.name}'s card. Collect it from the school office.`
                : `Your school will print ${guardian.name}'s card and hand it to you. You don't print it yourself.`}
              {card.requestedAt
                ? ` Requested ${format(new Date(card.requestedAt), "d MMM, h:mm a")}.`
                : ""}
            </p>
          </div>
        ) : price ? (
          <div className="space-y-2">
            <Button
              variant="signal"
              className="w-full"
              disabled={busy || !child}
              onClick={() => void onRequest()}
            >
              {busy ? <GoGuardLoader /> : <CreditCard />} Request physical card ·{" "}
              {naira(price)}
            </Button>
            <p className="text-xs text-muted-foreground">
              Tapping means you agree to {naira(price)} for a card for {guardian.name}. Your school
              prints it and you collect it from the office.
            </p>
          </div>
        ) : (
          <p className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
            Your school hasn't set a price for a physical card yet. Until then, show the pass on
            this phone.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

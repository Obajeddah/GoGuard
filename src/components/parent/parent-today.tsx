import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Clock3, UserX } from "lucide-react";
import { toast } from "sonner";

import { notifyParentArriving, setChildAbsence } from "@/lib/parent-app.functions";
import { useParentHub } from "@/hooks/use-parent-hub";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "your child") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * One tap for the parent who is on the way: it speaks for every child on the
 * link, because the parent travels once, not once per child.
 */
export function ParentTodayActions({ pwaToken }: { pwaToken: string }) {
  const hub = useParentHub(pwaToken);
  const arrive = useServerFn(notifyParentArriving);
  const queryClient = useQueryClient();
  const [minutes, setMinutes] = useState(5);
  const [busy, setBusy] = useState(false);

  const children = hub.data?.children ?? [];
  const waiting = children.filter((c) => !c.absence && !c.atSchool);

  async function onArrive() {
    if (!waiting.length) {
      toast.message("Everyone is already at school today.");
      return;
    }
    setBusy(true);
    try {
      const res = await arrive({ data: { pwaToken, memberIds: waiting.map((c) => c.id), minutes } });
      const names = listNames(res.names);
      toast.success(
        res.recent
          ? `The school already knows you're coming for ${names}.`
          : `The gate knows you're about ${res.minutes} minutes away for ${names}.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't reach the school.");
    } finally {
      setBusy(false);
    }
  }

  if (!children.length) return null;
  const away = children.filter((c) => c.absence);

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div>
          <h3 className="font-semibold">I'm close</h3>
          <p className="text-sm text-muted-foreground">
            {waiting.length
              ? `Tells the gate you're on the way for ${listNames(waiting.map((c) => c.name))}.`
              : away.length
                ? "Nobody is expected at the gate today."
                : "Everyone has been scanned in today, so the gate doesn't need a heads up."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="h-10 rounded-xl border bg-background px-2 text-sm"
            aria-label="Minutes away"
          >
            {[5, 10, 15, 20, 30].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
          <Button
            variant="signal"
            className="flex-1"
            disabled={busy || !waiting.length}
            onClick={() => void onArrive()}
          >
            {busy ? <GoGuardLoader /> : <Clock3 />} I'm close
          </Button>
        </div>
        {away.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Absent today: {listNames(away.map((c) => c.name))}.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The absent switch beside the alerts button: one tap tells the class the child
 * is not coming today. It works like a mute button, so a second tap brings them
 * back. The state lives on the child, not the phone, so the second phone in a
 * family shows it too.
 */
export function ParentAwayToggle({
  pwaToken,
  childId,
  childName,
  onChanged,
}: {
  pwaToken: string;
  childId: string;
  childName: string;
  onChanged?: () => void;
}) {
  const hub = useParentHub(pwaToken);
  const absence = useServerFn(setChildAbsence);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const child = hub.data?.children.find((c) => c.id === childId) ?? null;
  const absent = !!child?.absence;

  async function toggle() {
    setBusy(true);
    try {
      await absence({ data: { pwaToken, memberId: childId, absent: !absent } });
      toast.success(
        absent
          ? `${childName} is expected back today.`
          : `${childName} is marked absent today. The class register shows it.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant={absent ? "signal" : "outline"}
      className={cn("h-10 shrink-0 gap-1.5 px-3", absent && "border-signal/60")}
      disabled={busy || !child}
      aria-pressed={absent}
      aria-label={absent ? `${childName} is marked absent today. Bring them back` : `Mark ${childName} absent today`}
      title={absent ? `${childName} is marked absent today` : `Absent today: mark ${childName} absent`}
      onClick={() => void toggle()}
    >
      {busy ? (
        <GoGuardLoader />
      ) : absent ? (
        <Check className="size-4" />
      ) : (
        <UserX className="size-4" />
      )}
      <span className="text-xs font-medium">{absent ? "Absent" : "Absent today"}</span>
    </Button>
  );
}

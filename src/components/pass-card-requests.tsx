import { GoGuardLoader } from "@/components/goguard-loader";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, CreditCard, Printer } from "lucide-react";
import { toast } from "sonner";

import { getPassCardRequests, markPassCardPrinted } from "@/lib/parent-app.functions";
import { naira } from "@/lib/pickup-pass";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface CardRequest {
  id: string;
  memberId: string;
  guardianId: string;
  childName: string;
  className: string | null;
  branch: string | null;
  guardianName: string;
  relationship: string | null;
  photoUrl: string | null;
  price: number;
  status: "requested" | "printed";
  requestedAt: string;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );

/**
 * The school's side of a physical GoGuard Pass: a family asks for one from their
 * Settings, the office sees the card already made up with the guardian's face,
 * prints it and marks it handed over. Parents never print their own card, and a
 * one-time pick-up code never becomes one.
 */
export function PassCardRequests() {
  const load = useServerFn(getPassCardRequests);
  const markPrinted = useServerFn(markPassCardPrinted);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["pass-card-requests"],
    queryFn: () => load(),
    refetchInterval: 60_000,
  });

  const done = useMutation({
    mutationFn: (requestId: string) => markPrinted({ data: { requestId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pass-card-requests"] });
      toast.success("Marked as handed over. The parent sees the card is ready.");
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "That didn't save. Please try again."),
  });

  const requests = query.data?.requests ?? [];
  const waiting = requests.filter((r) => r.status === "requested");
  const printed = requests.filter((r) => r.status === "printed");

  function printCards(list: CardRequest[]) {
    if (!list.length) return;
    const school = query.data?.orgName ?? "School";
    const cards = list
      .map(
        (r) => `<section class="card">
          <div class="top">
            <div>
              <p class="brand">GoGuard Pass</p>
              <p class="school">${escapeHtml(school)}</p>
            </div>
            ${
              r.photoUrl
                ? `<img class="photo" src="${escapeHtml(r.photoUrl)}" alt="" />`
                : `<div class="photo blank"></div>`
            }
          </div>
          <div>
            <p class="name">${escapeHtml(r.guardianName)}</p>
            <p class="role">${escapeHtml(r.relationship ?? "Guardian")}</p>
            <p class="class">For ${escapeHtml(r.childName)}${
              r.className ? ` &middot; ${escapeHtml(r.className)}` : ""
            }${r.branch ? ` &middot; ${escapeHtml(r.branch)}` : ""}</p>
          </div>
          <div class="foot">
            <span>Present at the gate</span>
            <span>${escapeHtml(school)}</span>
          </div>
        </section>`,
      )
      .join("");
    const page = `<!doctype html><html><head><meta charset="utf-8" /><title>Physical GoGuard Pass</title>
      <style>
        @page { margin: 10mm; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #fff; }
        .card { width: 85.6mm; height: 54mm; padding: 5mm; margin: 0 0 6mm; border-radius: 4mm;
          background: #1d3a30; color: #f4efe2; display: flex; flex-direction: column;
          justify-content: space-between; page-break-inside: avoid; }
        .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 3mm; }
        .brand { margin: 0; font-size: 7pt; letter-spacing: .18em; text-transform: uppercase; color: #cdd8cc; }
        .school { margin: 1mm 0 0; font-size: 10pt; font-weight: 700; }
        .photo { width: 16mm; height: 16mm; border-radius: 3mm; object-fit: cover; border: .4mm solid #cdd8cc; }
        .photo.blank { background: #2c4a3f; }
        .name { margin: 0; font-size: 14pt; font-weight: 800; line-height: 1.1; }
        .role { margin: .5mm 0 0; font-size: 7.5pt; letter-spacing: .08em; text-transform: uppercase; color: #cdd8cc; }
        .class { margin: 1mm 0 0; font-size: 8pt; color: #cdd8cc; }
        .foot { display: flex; justify-content: space-between; gap: 3mm; font-size: 7pt; color: #cdd8cc; }
      </style></head><body>${cards}</body></html>`;
    const win = window.open("", "_blank");
    if (!win) {
      toast.error("Your browser blocked the print window. Allow pop-ups for GoGuard.");
      return;
    }
    win.document.write(page);
    win.document.close();
    win.focus();
    // Give the photo a moment to load before the print sheet opens.
    setTimeout(() => win.print(), 600);
  }

  return (
    <section className="rounded-3xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <CreditCard className="size-4" /> Physical cards
        </h2>
        {query.data?.price ? (
          <span className="text-xs text-muted-foreground">
            Parents are charged {naira(query.data.price)} per card
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            No price set. Add one under Settings, Parent app.
          </span>
        )}
      </div>

      {query.isLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
      ) : requests.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No family has asked for a physical card yet. A parent requests one from their Settings, for
          a guardian who has no phone or cannot always carry one.
        </p>
      ) : (
        <>
          {waiting.length > 0 && (
            <>
              <div className="mt-4 flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{waiting.length} waiting to print</p>
                <Button size="sm" variant="outline" onClick={() => printCards(waiting)}>
                  <Printer /> Print all
                </Button>
              </div>
              <ul className="mt-2 space-y-2">
                {waiting.map((r) => (
                  <li key={r.id} className="rounded-2xl border bg-background p-3">
                    <div className="flex items-start gap-3">
                      {r.photoUrl ? (
                        <img
                          src={r.photoUrl}
                          alt={r.guardianName}
                          className="size-12 shrink-0 rounded-xl object-cover"
                        />
                      ) : (
                        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted">
                          <CreditCard className="size-5 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{r.guardianName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {r.relationship ?? "Guardian"} · for {r.childName}
                          {r.className ? `, ${r.className}` : ""}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {new Date(r.requestedAt).toLocaleDateString("en-NG", {
                            day: "numeric",
                            month: "short",
                          })}
                        </p>
                      </div>
                      <Badge variant="secondary">{naira(r.price)}</Badge>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Button size="sm" variant="outline" onClick={() => printCards([r])}>
                        <Printer /> Print card
                      </Button>
                      <Button
                        size="sm"
                        variant="signal"
                        disabled={done.isPending && done.variables === r.id}
                        onClick={() => done.mutate(r.id)}
                      >
                        {done.isPending && done.variables === r.id ? (
                          <GoGuardLoader />
                        ) : (
                          <Check />
                        )}
                        Handed over
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {printed.length > 0 && (
            <details className="mt-4" open={waiting.length === 0}>
              <summary className="cursor-pointer text-sm font-medium">
                Already printed ({printed.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {printed.map((r) => (
                  <li
                    key={r.id}
                    className={cn(
                      "flex items-center gap-3 rounded-2xl bg-muted/60 p-3 text-sm",
                      "text-muted-foreground",
                    )}
                  >
                    <Check className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {r.guardianName} · for {r.childName}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => printCards([r])}>
                      <Printer /> Print again
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

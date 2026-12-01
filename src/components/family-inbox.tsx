import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { formatDistanceToNow } from "date-fns";
import { BellRing, MessageSquare, Search, Send, UserX, Users } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { getFamilyInbox, replyToFamily, sendSchoolNotice } from "@/lib/parent-app.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type InboxRow = {
  id: string;
  memberId: string | null;
  childName: string;
  className: string | null;
  message: string;
  createdAt: string;
};

/**
 * The office side of the parent app: who is on the way, who is away today and
 * what families have written. The search narrows everything by child or class,
 * and the composer writes to one family or to every family at once.
 */
export function FamilyInbox() {
  const inbox = useServerFn(getFamilyInbox);
  const reply = useServerFn(replyToFamily);
  const notice = useServerFn(sendSchoolNotice);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [openReply, setOpenReply] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [recipient, setRecipient] = useState<string>("all");
  const [broadcast, setBroadcast] = useState("");
  const [broadcasting, setBroadcasting] = useState(false);
  const [open, setOpen] = useState<"arrivals" | "absences" | "messages" | null>(null);

  const query = useQuery({
    queryKey: ["family-inbox"],
    queryFn: () => inbox(),
    refetchInterval: 30_000,
  });

  const families = query.data?.families ?? [];
  const term = search.trim().toLowerCase();
  const matches = (row: InboxRow) =>
    !term ||
    row.childName.toLowerCase().includes(term) ||
    (row.className ?? "").toLowerCase().includes(term);

  const messages = useMemo(
    () => (query.data?.messages ?? []).filter(matches),
    [query.data?.messages, term],
  );
  const arrivals = useMemo(
    () => (query.data?.arrivals ?? []).filter(matches),
    [query.data?.arrivals, term],
  );
  const absences = useMemo(
    () => (query.data?.absences ?? []).filter(matches),
    [query.data?.absences, term],
  );
  const shownFamilies = useMemo(
    () =>
      families.filter(
        (f) =>
          !term ||
          f.name.toLowerCase().includes(term) ||
          (f.className ?? "").toLowerCase().includes(term),
      ),
    [families, term],
  );

  const searching = !!term;
  const noHits =
    searching && messages.length === 0 && arrivals.length === 0 && absences.length === 0;

  async function send(memberId: string) {
    if (text.trim().length < 2) {
      toast.error("Write a short message first.");
      return;
    }
    setSending(true);
    try {
      const res = await reply({ data: { memberId, message: text.trim() } });
      setText("");
      setOpenReply(null);
      toast.success(
        res.emailed
          ? "Sent to the family's app and their email."
          : "Sent to the family's app.",
      );
      void queryClient.invalidateQueries({ queryKey: ["family-inbox"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't send. Please try again.");
    } finally {
      setSending(false);
    }
  }

  async function sendNotice() {
    const body = broadcast.trim();
    if (body.length < 2) {
      toast.error("Write a short message first.");
      return;
    }
    const ids =
      recipient === "all"
        ? families.map((f) => f.id)
        : families.filter((f) => f.id === recipient).map((f) => f.id);
    if (!ids.length) {
      toast.error("No family on the parent app matches that choice.");
      return;
    }
    setBroadcasting(true);
    try {
      const res = await notice({ data: { memberIds: ids, message: body } });
      setBroadcast("");
      toast.success(
        recipient === "all"
          ? `Sent to ${res.sent} ${res.sent === 1 ? "family" : "families"}.`
          : "Sent to the family's app.",
      );
      void queryClient.invalidateQueries({ queryKey: ["family-inbox"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't send. Please try again.");
    } finally {
      setBroadcasting(false);
    }
  }

  return (
    <section className="min-w-0 rounded-3xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">From families</h2>
        <span className="text-xs text-muted-foreground">Parent app inbox</span>
      </div>

      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by child name or class"
          className="h-9 pl-9"
          aria-label="Search families by name or class"
        />
      </div>

      {query.isLoading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="mt-3 min-w-0 space-y-3">
          {noHits && (
            <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
              Nobody called “{search.trim()}” is in today's inbox. Try another name or a class.
            </p>
          )}

          {/* Three counts a school can tap: who is on the way, who is marked
              absent, and what families have written. */}
          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-expanded={open === "arrivals"}
              onClick={() => setOpen(open === "arrivals" ? null : "arrivals")}
              className={cn(
                "rounded-2xl p-3 text-left transition",
                open === "arrivals"
                  ? "bg-signal text-signal-foreground"
                  : "bg-muted hover:bg-muted/70",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <BellRing className="size-3.5" /> On the way
              </span>
              <span className="mt-1 block font-display text-2xl font-bold">{arrivals.length}</span>
              <span className="text-[11px] opacity-80">
                {arrivals.length === 1 ? "parent tapped I'm close" : "parents tapped I'm close"}
              </span>
            </button>
            <button
              type="button"
              aria-expanded={open === "absences"}
              onClick={() => setOpen(open === "absences" ? null : "absences")}
              className={cn(
                "rounded-2xl p-3 text-left transition",
                open === "absences"
                  ? "bg-ink text-ink-foreground"
                  : "bg-muted hover:bg-muted/70",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <UserX className="size-3.5" /> Absent today
              </span>
              <span className="mt-1 block font-display text-2xl font-bold">{absences.length}</span>
              <span className="text-[11px] opacity-80">
                {absences.length === 1 ? "child marked away" : "children marked away"}
              </span>
            </button>
            <button
              type="button"
              aria-expanded={open === "messages"}
              onClick={() => setOpen(open === "messages" ? null : "messages")}
              className={cn(
                "rounded-2xl p-3 text-left transition",
                open === "messages"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted hover:bg-muted/70",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <MessageSquare className="size-3.5" /> Messages
              </span>
              <span className="mt-1 block font-display text-2xl font-bold">{messages.length}</span>
              <span className="text-[11px] opacity-80">
                {messages.length === 1 ? "family wrote to the office" : "families wrote to the office"}
              </span>
            </button>
          </div>

          {!open && (
            <p className="text-xs text-muted-foreground">
              Tap a card to see its list. The search above filters every list.
            </p>
          )}

          {open === "arrivals" && (
            <div>
              {arrivals.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {searching ? "No match here." : "Nobody has tapped I'm close yet."}
                </p>
              ) : (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {arrivals.map((a) => (
                    <li key={a.id} className="rounded-xl bg-signal/10 px-3 py-2 text-sm">
                      <span className="font-medium">{a.childName}</span>
                      {a.className ? (
                        <span className="text-muted-foreground"> · {a.className}</span>
                      ) : null}{" "}
                      ·{" "}
                      <span className="text-muted-foreground">
                        {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}
                      </span>
                      <p className="break-words text-xs text-muted-foreground">{a.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {open === "absences" && (
            <div>
              {absences.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {searching ? "No match here." : "No absence reported today."}
                </p>
              ) : (
                <>
                  <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {absences.map((a) => (
                      <li key={a.id} className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
                        <span className="font-medium">{a.childName}</span>
                        {a.className ? (
                          <span className="text-muted-foreground"> · {a.className}</span>
                        ) : null}
                        <p className="break-words text-xs text-muted-foreground">{a.message}</p>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Children who use the bus are skipped in the bus app today.
                  </p>
                </>
              )}
            </div>
          )}

          {open === "messages" && (
            <div>
              {messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {searching ? "No match here." : "No new messages from parents."}
                </p>
              ) : (
                <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <li key={m.id} className="min-w-0 rounded-xl bg-muted/60 px-3 py-2 text-sm">
                      <p className="text-xs font-semibold">
                        {m.childName}
                        {m.className ? (
                          <span className="font-normal text-muted-foreground"> · {m.className}</span>
                        ) : null}
                      </p>
                      <div className="mt-0.5 flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 break-words">{m.message}</p>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatDistanceToNow(new Date(m.createdAt), { addSuffix: true })}
                        </span>
                      </div>
                      {m.memberId && (
                        <div className="mt-1">
                          {openReply === m.id ? (
                            <div className="mt-2 space-y-2">
                              <Textarea
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                placeholder={`Reply to ${m.childName}'s family`}
                                rows={2}
                                maxLength={1000}
                              />
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant="signal"
                                  disabled={sending}
                                  onClick={() => void send(m.memberId!)}
                                >
                                  <Send /> Send
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setOpenReply(null);
                                    setText("");
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="text-xs font-medium underline"
                              onClick={() => {
                                setOpenReply(m.id);
                                setText("");
                              }}
                            >
                              Reply
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <Card className="overflow-hidden border-primary/25">
            <CardContent className="min-w-0 space-y-2 pt-4">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <Users className="size-4" /> Message parents
              </p>
              <p className="text-xs text-muted-foreground">
                Send to one family, or to every family on the parent app at once.
              </p>
              <select
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
                aria-label="Who to message"
              >
                <option value="all">All parents ({shownFamilies.length})</option>
                {shownFamilies.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                    {f.className ? ` · ${f.className}` : ""}
                  </option>
                ))}
              </select>
              {searching && shownFamilies.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No family matches “{search.trim()}”, so there is nobody to send to.
                </p>
              )}
              <Textarea
                value={broadcast}
                onChange={(e) => setBroadcast(e.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Write the notice. Keep it short and clear."
              />
              <Button
                variant="signal"
                className="w-full"
                disabled={broadcasting || shownFamilies.length === 0}
                onClick={() => void sendNotice()}
              >
                {broadcasting ? <Send className="animate-pulse" /> : <Send />}
                {recipient === "all"
                  ? `Send to all ${shownFamilies.length} parents`
                  : "Send to this family"}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}

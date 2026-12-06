import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { formatDistanceToNow } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  BellRing,
  Mail,
  MailOpen,
  MessageSquare,
  Search,
  Send,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { getFamilyInbox, replyToFamily, sendSchoolNotice } from "@/lib/parent-app.functions";
import { useAdminFamilyInboxState } from "@/hooks/use-admin-family-inbox";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type InboxRow = {
  id: string;
  memberId: string | null;
  childName: string;
  className: string | null;
  message: string;
  createdAt: string;
  direction: "received" | "sent";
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
  const [familyLimit, setFamilyLimit] = useState(100);
  const [familySearch, setFamilySearch] = useState("");

  // Wait for a pause in typing before asking the server, so a search does not
  // fire one request per letter at a large school.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFamilySearch(search.trim());
      setFamilyLimit(100);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useQuery({
    queryKey: ["family-inbox", familyLimit, familySearch],
    queryFn: () =>
      inbox({
        data: { q: familySearch, familyLimit, familyOffset: 0 },
      }),
    refetchInterval: 30_000,
  });

  const families = query.data?.families ?? [];
  const familiesTotal = query.data?.familiesTotal ?? families.length;
  const term = search.trim().toLowerCase();
  const matches = (row: InboxRow) =>
    !term ||
    row.childName.toLowerCase().includes(term) ||
    (row.className ?? "").toLowerCase().includes(term);

  const allMessages = useMemo<InboxRow[]>(() => {
    const received = (query.data?.messages ?? []).map((m) => ({
      ...m,
      direction: "received" as const,
    }));
    const sent = (query.data?.sent ?? []).map((m) => ({
      ...m,
      direction: "sent" as const,
    }));
    return [...received, ...sent].filter(matches);
  }, [query.data?.messages, query.data?.sent, term]);

  const inboxState = useAdminFamilyInboxState(allMessages.map((m) => m.id));
  const receivedMessages = useMemo(
    () => allMessages.filter((m) => m.direction === "received"),
    [allMessages],
  );
  const sentMessages = useMemo(
    () => allMessages.filter((m) => m.direction === "sent"),
    [allMessages],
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
    searching && receivedMessages.length === 0 && arrivals.length === 0 && absences.length === 0;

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
    // "All" is resolved on the server, so a large school sends to every family
    // even though the picker only loaded one page.
    if (recipient === "all" && familiesTotal === 0) {
      toast.error("No family on the parent app matches that choice.");
      return;
    }
    setBroadcasting(true);
    try {
      const res = await notice({
        data:
          recipient === "all"
            ? { all: true, message: body }
            : { memberIds: [recipient], message: body },
      });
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
              <span className="mt-1 block font-display text-2xl font-bold">{receivedMessages.length}</span>
              <span className="text-[11px] opacity-80">
                {receivedMessages.length === 1 ? "family wrote to the office" : "families wrote to the office"}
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
              <Tabs defaultValue="received" className="w-full">
                <TabsList className="grid w-full grid-cols-3">
                  <TabsTrigger value="received">
                    Received ({receivedMessages.filter((m) => !inboxState.isArchived(m.id)).length})
                  </TabsTrigger>
                  <TabsTrigger value="sent">
                    Sent ({sentMessages.filter((m) => !inboxState.isArchived(m.id)).length})
                  </TabsTrigger>
                  <TabsTrigger value="archive">
                    Archive ({allMessages.filter((m) => inboxState.isArchived(m.id)).length})
                  </TabsTrigger>
                </TabsList>

                {(["received", "sent", "archive"] as const).map((tab) => {
                  const list =
                    tab === "received"
                      ? receivedMessages.filter((m) => !inboxState.isArchived(m.id))
                      : tab === "sent"
                        ? sentMessages.filter((m) => !inboxState.isArchived(m.id))
                        : allMessages.filter((m) => inboxState.isArchived(m.id));
                  return (
                    <TabsContent key={tab} value={tab} className="mt-3">
                      {list.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {searching ? "No match here." : "Nothing here yet."}
                        </p>
                      ) : (
                        <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
                          {list.map((m) => {
                            const read = inboxState.isRead(m.id);
                            const archived = inboxState.isArchived(m.id);
                            return (
                              <li
                                key={m.id}
                                className={cn(
                                  "min-w-0 rounded-xl px-3 py-2 text-sm",
                                  !read && !archived ? "bg-primary/5 ring-1 ring-primary/20" : "bg-muted/60",
                                )}
                              >
                                <p className="text-xs font-semibold">
                                  {m.childName}
                                  {m.className ? (
                                    <span className="font-normal text-muted-foreground"> · {m.className}</span>
                                  ) : null}
                                  <span className="ml-2 font-normal text-muted-foreground">
                                    {m.direction === "sent" ? "(sent)" : ""}
                                  </span>
                                </p>
                                <div className="mt-0.5 flex items-start justify-between gap-2">
                                  <p className="min-w-0 flex-1 break-words">{m.message}</p>
                                  <span className="shrink-0 text-[11px] text-muted-foreground">
                                    {formatDistanceToNow(new Date(m.createdAt), { addSuffix: true })}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => (read ? inboxState.markUnread(m.id) : inboxState.markRead(m.id))}
                                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                                  >
                                    {read ? (
                                      <>
                                        <Mail className="size-3" /> Mark as unread
                                      </>
                                    ) : (
                                      <>
                                        <MailOpen className="size-3" /> Mark as read
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => (archived ? inboxState.unarchive(m.id) : inboxState.archive(m.id))}
                                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                                  >
                                    {archived ? (
                                      <>
                                        <ArchiveRestore className="size-3" /> Put back
                                      </>
                                    ) : (
                                      <>
                                        <Archive className="size-3" /> Archive
                                      </>
                                    )}
                                  </button>
                                  {m.direction === "received" && m.memberId && (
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
                                {openReply === m.id && (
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
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </TabsContent>
                  );
                })}
              </Tabs>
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
                <option value="all">All parents ({familiesTotal})</option>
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
              {query.data?.familiesHasMore && familyLimit < 500 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setFamilyLimit((limit) => Math.min(limit + 100, 500))}
                >
                  Load more families
                </Button>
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

import { GoGuardLoader } from "@/components/goguard-loader";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format, formatDistanceToNow } from "date-fns";
import { Inbox, Send, Archive, ArchiveRestore, Mail, MailOpen } from "lucide-react";
import { toast } from "sonner";

import { sendSchoolMessage } from "@/lib/parent-app.functions";
import { useParentInboxState } from "@/hooks/use-parent-inbox";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Filter = "all" | "school" | "updates";

const labelFor = (kind: string) => {
  if (kind === "school_note") return "School office";
  if (kind.startsWith("pupil_")) return "Bus";
  if (kind.startsWith("pickup_")) return "Pick-up";
  return "Update";
};

/**
 * The child's inbox and a direct line to the school office. School replies and
 * trip notices arrive here; what a parent writes lands in the office inbox and
 * their answer comes back to this same thread.
 */
export function ParentInboxView({
  pwaToken,
  focusChildId,
  focusMessageId,
}: {
  pwaToken: string;
  focusChildId?: string | undefined;
  focusMessageId?: string | undefined;
}) {
  const queryClient = useQueryClient();
  const {
    hub,
    inbox,
    live,
    archived,
    isRead,
    markRead,
    markUnread,
    markAllRead,
    unreadCount,
    archive,
    unarchive,
  } = useParentInboxState(pwaToken);
  const send = useServerFn(sendSchoolMessage);
  const [childId, setChildId] = useState<string>(focusChildId ?? "all");
  const [filter, setFilter] = useState<Filter>("all");
  const [composeFor, setComposeFor] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const children = hub.data?.children ?? [];

  // Opened from a notification: that message is read and brought into view, so
  // a tap lands on the note instead of a list to search through.
  useEffect(() => {
    if (!focusMessageId || hub.isLoading) return;
    const node = document.querySelector<HTMLElement>(
      `[data-message-id="${focusMessageId}"]`,
    );
    if (!node) return;
    markRead(focusMessageId);
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    node.classList.add("ring-2", "ring-primary");
    const clear = setTimeout(() => node.classList.remove("ring-2", "ring-primary"), 2500);
    return () => clearTimeout(clear);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMessageId, hub.isLoading]);

  const items = useMemo(() => {
    // The archive holds only what was filed away; the inbox holds only what is
    // still live, so it stays quiet once a family clears it.
    const base = showArchived ? inbox.filter((i) => archived.has(i.id)) : live;
    const byChild = childId === "all" ? base : base.filter((i) => i.memberId === childId);
    if (filter === "school") return byChild.filter((i) => i.fromSchool);
    if (filter === "updates") return byChild.filter((i) => !i.fromSchool);
    return byChild;
  }, [inbox, live, archived, childId, filter, showArchived]);

  async function onSend(memberId: string) {
    if (text.trim().length < 2) {
      toast.error("Write a short message first.");
      return;
    }
    setBusy(true);
    try {
      await send({ data: { pwaToken, memberId, message: text.trim() } });
      setText("");
      setComposeFor(null);
      toast.success("Sent to the school office. Their reply appears here.");
      await queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Inbox</h1>
        <p className="text-sm text-muted-foreground">
          School notes, bus updates and your replies, all in one place.
        </p>
      </div>

      {children.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={childId === "all" ? "signal" : "outline"}
            className="shrink-0"
            onClick={() => setChildId("all")}
          >
            All children
          </Button>
          {children.map((c) => (
            <Button
              key={c.id}
              size="sm"
              variant={childId === c.id ? "signal" : "outline"}
              className="shrink-0"
              onClick={() => setChildId(c.id)}
            >
              {c.name}
            </Button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "all", label: "Everything" },
            { id: "school", label: "School office" },
            { id: "updates", label: "App updates" },
          ] as { id: Filter; label: string }[]
        ).map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={filter === option.id ? "signal" : "outline"}
            className="shrink-0 rounded-full"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <CardContent className="min-w-0 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Inbox className="size-4" /> {showArchived ? "Archived" : "Messages"}
            </h2>
            <div className="flex items-center gap-3">
              {!showArchived && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="text-xs font-medium text-muted-foreground underline"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="text-xs font-medium text-muted-foreground underline"
                aria-pressed={showArchived}
              >
                {showArchived ? "Back to inbox" : "Open archive"}
              </button>
            </div>
          </div>

          {hub.isLoading ? (
            <div className="flex justify-center py-8">
              <GoGuardLoader className="size-5 text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {showArchived
                ? "Nothing archived yet. Messages you file away wait here."
                : filter === "school"
                  ? "No notes from the school office yet."
                  : filter === "updates"
                    ? "No app updates yet. Scans, the bus and pick-up show here."
                    : "Nothing new. School notes and bus updates will appear here."}
            </p>
          ) : (
            <ul className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-1">
              {items.map((item) => {
                const read = isRead(item.id);
                // A note written by the school office is the one a parent must
                // not miss, so it reads like a letter, not like a bus ping.
                return (
                  <li
                    key={item.id}
                    data-message-id={item.id}
                    className={cn(
                      "rounded-xl px-3 py-2.5",
                      item.fromSchool
                        ? "border-l-4 border-signal bg-signal/10"
                        : !read && !showArchived
                          ? "bg-primary/5 ring-1 ring-primary/20"
                          : "bg-muted/60",
                    )}
                  >
                    {/* Opening the message is what marks it read. */}
                    <button
                      type="button"
                      onClick={() => markRead(item.id)}
                      className="block w-full text-left"
                      aria-label={read ? undefined : "Mark this message as read"}
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] uppercase tracking-wide text-muted-foreground">
                        <span className={cn("font-semibold", item.fromSchool && "text-foreground")}>
                          {labelFor(item.kind)}
                        </span>
                        <span>·</span>
                        <span className="min-w-0 truncate">{item.childName}</span>
                        {!read && !showArchived && (
                          <span className="ml-auto shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                            New
                          </span>
                        )}
                      </div>
                      <p
                        className={cn(
                          "mt-1 break-words",
                          item.fromSchool
                            ? "text-[15px] font-medium leading-relaxed"
                            : "text-sm",
                          !read && "font-medium",
                        )}
                      >
                        {item.message}
                      </p>
                    </button>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p
                        className="text-[11px] text-muted-foreground"
                        title={format(new Date(item.createdAt), "EEE d MMM, h:mm a")}
                      >
                        {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                      </p>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => (read ? markUnread(item.id) : markRead(item.id))}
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
                          onClick={() => (showArchived ? unarchive(item.id) : archive(item.id))}
                          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          aria-label={
                            showArchived ? "Put this message back" : "Archive this message"
                          }
                        >
                          {showArchived ? (
                            <>
                              <ArchiveRestore className="size-3" /> Put back
                            </>
                          ) : (
                            <>
                              <Archive className="size-3" /> Archive
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {filter === "school" && !showArchived && (
        <Card className="overflow-hidden">
          <CardContent className="min-w-0 pt-4">
            <h2 className="font-semibold">Message the school</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Goes straight to the school office inbox. Their reply comes back here.
            </p>
            <div className="mt-3 space-y-2">
              {children.length > 1 && (
                <select
                  value={composeFor ?? children[0]?.id ?? ""}
                  onChange={(e) => setComposeFor(e.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
                  aria-label="About which child"
                >
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      About {c.name}
                    </option>
                  ))}
                </select>
              )}
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Write your message. Keep it short and clear."
              />
              <Button
                variant="signal"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  const memberId = composeFor ?? children[0]?.id;
                  if (!memberId) {
                    toast.error("No child is linked to this app yet.");
                    return;
                  }
                  void onSend(memberId);
                }}
              >
                {busy ? <GoGuardLoader /> : <Send />} Send to school
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

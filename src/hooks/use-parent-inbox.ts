import { useCallback, useEffect, useState } from "react";

import { useParentHub } from "./use-parent-hub";

const suffix = (pwaToken: string) => pwaToken.slice(0, 12);

export const inboxArchiveKey = (pwaToken: string) =>
  `goguard_parent_inbox_archived_${suffix(pwaToken)}`;
export const inboxSeenKey = (pwaToken: string) => `goguard_parent_inbox_seen_${suffix(pwaToken)}`;

/** Sent when this phone reads, files or puts back a message. */
export const INBOX_CHANGED = "goguard:inbox-changed";

function readArchived(pwaToken: string): Set<string> {
  try {
    const raw = localStorage.getItem(inboxArchiveKey(pwaToken));
    return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set<string>();
  }
}

function readSeen(pwaToken: string): number {
  try {
    return Number(localStorage.getItem(inboxSeenKey(pwaToken)) ?? 0);
  } catch {
    return 0;
  }
}

/**
 * One shared view of the child's inbox: what is filed away, what this phone has
 * already read, and how many messages are still waiting. The tab bar and the
 * inbox screen both use it, so the red count on the icon always matches the
 * list behind it.
 */
export function useParentInboxState(pwaToken: string) {
  const hub = useParentHub(pwaToken);
  const [archived, setArchived] = useState<Set<string>>(() => new Set<string>());
  const [seenAt, setSeenAt] = useState(0);

  const reread = useCallback(() => {
    setArchived(readArchived(pwaToken));
    setSeenAt(readSeen(pwaToken));
  }, [pwaToken]);

  useEffect(() => {
    reread();
    const onChange = () => reread();
    window.addEventListener(INBOX_CHANGED, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(INBOX_CHANGED, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [reread]);

  const inbox = hub.data?.inbox ?? [];
  const live = inbox.filter((item) => !archived.has(item.id));
  const unreadCount = live.filter((item) => new Date(item.createdAt).getTime() > seenAt).length;
  const archivedCount = inbox.length - live.length;

  const archive = useCallback(
    (id: string) => {
      setArchived((prev) => {
        const next = new Set(prev);
        next.add(id);
        try {
          localStorage.setItem(inboxArchiveKey(pwaToken), JSON.stringify([...next]));
        } catch {
          // Storage can be blocked; the message still leaves the list for now.
        }
        return next;
      });
      window.dispatchEvent(new Event(INBOX_CHANGED));
    },
    [pwaToken],
  );

  const unarchive = useCallback(
    (id: string) => {
      setArchived((prev) => {
        const next = new Set(prev);
        next.delete(id);
        try {
          localStorage.setItem(inboxArchiveKey(pwaToken), JSON.stringify([...next]));
        } catch {
          // ignore
        }
        return next;
      });
      window.dispatchEvent(new Event(INBOX_CHANGED));
    },
    [pwaToken],
  );

  const markSeen = useCallback(() => {
    const now = Date.now();
    try {
      localStorage.setItem(inboxSeenKey(pwaToken), String(now));
    } catch {
      // The unread count is helpful, not essential.
    }
    setSeenAt(now);
    window.dispatchEvent(new Event(INBOX_CHANGED));
  }, [pwaToken]);

  return { hub, inbox, live, archived, unreadCount, archivedCount, seenAt, archive, unarchive, markSeen };
}

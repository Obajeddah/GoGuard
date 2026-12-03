import { useCallback, useEffect, useMemo, useState } from "react";

import { useParentHub } from "./use-parent-hub";

const suffix = (pwaToken: string) => pwaToken.slice(0, 12);

export const inboxArchiveKey = (pwaToken: string) =>
  `goguard_parent_inbox_archived_${suffix(pwaToken)}`;
/** Messages this phone has actually opened, one id at a time. */
export const inboxReadKey = (pwaToken: string) => `goguard_parent_inbox_read_${suffix(pwaToken)}`;
/** Older builds stored one "last looked at" time; still read for migration. */
const legacySeenKey = (pwaToken: string) => `goguard_parent_inbox_seen_${suffix(pwaToken)}`;

/** Sent when this phone reads, files or puts back a message. */
export const INBOX_CHANGED = "goguard:inbox-changed";

function readSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set<string>();
  }
}

function writeSet(key: string, ids: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage can be blocked; the change still holds for this visit.
  }
}

function legacyMark(pwaToken: string): number {
  try {
    return Number(localStorage.getItem(legacySeenKey(pwaToken)) ?? 0);
  } catch {
    return 0;
  }
}

/**
 * One shared view of the child's inbox: what has been opened, what is filed
 * away, and how many messages are still new. The tab bar and the inbox screen
 * both use it, so the red count always matches the list behind it.
 *
 * The list itself is kept live by the app shell's socket, which refreshes this
 * read the moment the server says something changed.
 */
export function useParentInboxState(pwaToken: string) {
  const hub = useParentHub(pwaToken);
  const [archived, setArchived] = useState<Set<string>>(() => new Set<string>());
  const [read, setRead] = useState<Set<string>>(() => new Set<string>());

  const reread = useCallback(() => {
    const archiveKey = inboxArchiveKey(pwaToken);
    const readKey = inboxReadKey(pwaToken);
    setArchived(readSet(archiveKey));
    setRead(readSet(readKey));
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

  const inbox = useMemo(() => hub.data?.inbox ?? [], [hub.data?.inbox]);

  // Carry over what an older build had already shown as read, so a parent does
  // not open the app to a red count for messages they read yesterday.
  useEffect(() => {
    if (!inbox.length) return;
    const readKey = inboxReadKey(pwaToken);
    if (readSet(readKey).size) return;
    const legacy = legacyMark(pwaToken);
    if (!legacy) return;
    const alreadySeen = inbox
      .filter((item) => new Date(item.createdAt).getTime() <= legacy)
      .map((item) => item.id);
    if (!alreadySeen.length) return;
    const next = new Set(alreadySeen);
    writeSet(readKey, next);
    setRead(next);
    window.dispatchEvent(new Event(INBOX_CHANGED));
  }, [inbox, pwaToken]);

  const live = useMemo(() => inbox.filter((item) => !archived.has(item.id)), [inbox, archived]);
  const unreadCount = useMemo(
    () => live.filter((item) => !read.has(item.id)).length,
    [live, read],
  );

  // Saved and announced in the same tick: an event listener that re-reads the
  // stored value must never see the old one.
  const commit = useCallback(
    (
      key: string,
      next: Set<string>,
      set: (value: Set<string>) => void,
    ) => {
      writeSet(key, next);
      set(next);
      window.dispatchEvent(new Event(INBOX_CHANGED));
    },
    [],
  );

  const markRead = useCallback(
    (id: string) => {
      if (read.has(id)) return;
      const next = new Set(read);
      next.add(id);
      commit(inboxReadKey(pwaToken), next, setRead);
    },
    [read, pwaToken, commit],
  );

  const markUnread = useCallback(
    (id: string) => {
      if (!read.has(id)) return;
      const next = new Set(read);
      next.delete(id);
      commit(inboxReadKey(pwaToken), next, setRead);
    },
    [read, pwaToken, commit],
  );

  const markAllRead = useCallback(() => {
    const next = new Set(read);
    for (const item of inbox) next.add(item.id);
    commit(inboxReadKey(pwaToken), next, setRead);
  }, [read, inbox, pwaToken, commit]);

  const archive = useCallback(
    (id: string) => {
      const next = new Set(archived);
      next.add(id);
      commit(inboxArchiveKey(pwaToken), next, setArchived);
    },
    [archived, pwaToken, commit],
  );

  const unarchive = useCallback(
    (id: string) => {
      const next = new Set(archived);
      next.delete(id);
      commit(inboxArchiveKey(pwaToken), next, setArchived);
    },
    [archived, pwaToken, commit],
  );

  return {
    hub,
    inbox,
    live,
    archived,
    read,
    unreadCount,
    archivedCount: inbox.length - live.length,
    isRead: (id: string) => read.has(id),
    markRead,
    markUnread,
    markAllRead,
    archive,
    unarchive,
  };
}

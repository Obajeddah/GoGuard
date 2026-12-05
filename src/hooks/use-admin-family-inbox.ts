import { useCallback, useEffect, useMemo, useState } from "react";

const ARCHIVE_KEY = "goguard_admin_family_inbox_archived";
const READ_KEY = "goguard_admin_family_inbox_read";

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

export function useAdminFamilyInboxState(ids: string[]) {
  const [archived, setArchived] = useState<Set<string>>(() => readSet(ARCHIVE_KEY));
  const [read, setRead] = useState<Set<string>>(() => readSet(READ_KEY));

  const reread = useCallback(() => {
    setArchived(readSet(ARCHIVE_KEY));
    setRead(readSet(READ_KEY));
  }, []);

  useEffect(() => {
    const onChange = () => reread();
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
  }, [reread]);

  const commit = useCallback((key: string, next: Set<string>, set: (v: Set<string>) => void) => {
    writeSet(key, next);
    set(next);
  }, []);

  const markRead = useCallback(
    (id: string) => {
      if (read.has(id)) return;
      const next = new Set(read);
      next.add(id);
      commit(READ_KEY, next, setRead);
    },
    [read, commit],
  );

  const markUnread = useCallback(
    (id: string) => {
      if (!read.has(id)) return;
      const next = new Set(read);
      next.delete(id);
      commit(READ_KEY, next, setRead);
    },
    [read, commit],
  );

  const markAllRead = useCallback(
    (list: string[]) => {
      const next = new Set(read);
      for (const id of list) next.add(id);
      commit(READ_KEY, next, setRead);
    },
    [read, commit],
  );

  const archive = useCallback(
    (id: string) => {
      const next = new Set(archived);
      next.add(id);
      commit(ARCHIVE_KEY, next, setArchived);
    },
    [archived, commit],
  );

  const unarchive = useCallback(
    (id: string) => {
      const next = new Set(archived);
      next.delete(id);
      commit(ARCHIVE_KEY, next, setArchived);
    },
    [archived, commit],
  );

  const isRead = useCallback((id: string) => read.has(id), [read]);
  const isArchived = useCallback((id: string) => archived.has(id), [archived]);

  const unreadCount = useMemo(
    () => ids.filter((id) => !archived.has(id) && !read.has(id)).length,
    [ids, archived, read],
  );

  return {
    read,
    archived,
    isRead,
    isArchived,
    unreadCount,
    markRead,
    markUnread,
    markAllRead,
    archive,
    unarchive,
  };
}

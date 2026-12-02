/** Small display helpers shared by Guard's interface. */

export function formatRelative(iso: string): string {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * Only a plausible dashboard path reaches the model. Anything else is dropped,
 * so a crafted path cannot smuggle instructions into the system prompt.
 */
export function safePagePath(path: string | null | undefined): string | null {
  if (!path) return null;
  const clean = path.split(/[?#]/)[0] ?? "";
  if (!/^\/[a-z0-9/_-]*$/i.test(clean)) return null;
  return clean.slice(0, 120) || null;
}

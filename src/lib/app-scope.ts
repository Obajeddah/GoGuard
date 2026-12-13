/** The phone-only apps and the URL paths that belong to them. */
export type PhoneApp = "bus" | "guard";

/**
 * Which saved phone app a path belongs to. The bus sign-in lives under
 * /bus-app so it stays inside the bus app's manifest and offline scope.
 */
export function phoneAppForPath(pathname: string): PhoneApp | null {
  if (pathname === "/bus-app" || pathname.startsWith("/bus-app/")) return "bus";
  if (
    pathname === "/gate-scanner" ||
    pathname.startsWith("/gate-scanner/") ||
    pathname === "/scanner" ||
    pathname.startsWith("/scanner/")
  )
    return "guard";
  return null;
}

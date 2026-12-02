import { GoGuardLoader } from "@/components/goguard-loader";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

/**
 * Shown only if a page takes a moment to arrive, so a tap never lands on a
 * blank screen and feel slow. Most pages never show it: their code is warmed
 * in the background as soon as the app is open.
 */
function PendingPage() {
  return (
    <div
      className="flex min-h-[60vh] items-center justify-center bg-background"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-3">
        <GoGuardLoader className="size-9 text-primary" />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    </div>
  );
}

export const getRouter = () => {
  // Screens that were open a moment ago are reused instead of refetched, so
  // moving between pages is instant. Live screens (dashboard, fleet, bus) set
  // their own short refetch intervals on top of this.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Load a page's code as soon as its link is on screen, not after the tap,
    // so nothing has to wait for a download when it is opened.
    defaultPreload: "render",
    defaultPreloadDelay: 0,
    defaultPreloadStaleTime: 30_000,
    // Give taps immediate feedback instead of a blank screen, but only when a
    // page genuinely takes a moment.
    defaultPendingComponent: PendingPage,
    defaultPendingMs: 200,
    defaultPendingMinMs: 400,
  });

  return router;
};

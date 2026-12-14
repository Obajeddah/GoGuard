import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useLocation,
  useNavigate,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { supabase } from "@/integrations/supabase/client";
import { Toaster } from "@/components/ui/sonner";
import { CookieConsent } from "@/components/cookie-consent";
import { clearRememberChoice, sessionShouldEnd } from "@/lib/remember-me";
import { phoneAppForPath } from "@/lib/app-scope";
import { isBackendConfigured } from "@/lib/backend-config";
import { OG_IMAGE, SITE_NAME, SITE_URL, structuredData } from "@/lib/seo";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  // A preview or self-hosted build with no backend credentials is a setup
  // state, not a crash: say so instead of claiming something broke on our end.
  const notConnected = /Missing Supabase environment variable/i.test(
    (error as { message?: string })?.message ?? "",
  );
  if (notConnected) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            This build isn't connected to a database
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The landing and pricing pages work without one, but signing in, registering and gate
            passes need the Supabase keys from <code className="font-mono text-xs">.env</code>. Copy{" "}
            <code className="font-mono text-xs">.env.example</code>, fill in the values, then
            restart the dev server.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <a
              href="/"
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Go home
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: ({ matches }) => {
    // The parent app gets its own manifest, and a family link gets its own copy
    // whose start page carries the link. Phones read only the first manifest on
    // the page, so it must be chosen here rather than added per route.
    const parentMatch = [...matches]
      .reverse()
      .find((m) => typeof m.routeId === "string" && m.routeId.startsWith("/parent"));
    const parentToken = (parentMatch?.params as { token?: string } | undefined)?.token;
    // The driver and the guard each get their own phone app: saving it from
    // their page installs only that app, opening straight on that screen. The
    // path is used rather than the route id so the bus sign-in page, which is
    // inside /bus-app, also carries the bus manifest.
    const pathname = matches.at(-1)?.pathname ?? "";
    const phoneApp = phoneAppForPath(pathname);
    const manifestHref = parentToken
      ? `/api/parent-manifest/${parentToken}`
      : parentMatch
        ? "/parent-manifest.json"
        : phoneApp === "bus"
          ? "/bus-manifest.json"
          : phoneApp === "guard"
            ? "/guard-manifest.json"
            : "/manifest.webmanifest";
    const appTitle =
      parentToken || parentMatch
        ? "GoGuard Parent"
        : phoneApp === "bus"
          ? "GoGuard Bus"
          : phoneApp === "guard"
            ? "GoGuard Gate"
            : SITE_NAME;

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { name: "theme-color", content: "#1d3a30" },
        { title: "GoGuard · School Management & Child Safety Platform" },
        {
          name: "description",
          content:
            "GoGuard is a school management and child safety platform: pupils, attendance, QR gate passes and school transport in one place.",
        },
        { name: "application-name", content: appTitle },
        { name: "apple-mobile-web-app-title", content: appTitle },
        {
          name: "robots",
          content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        {
          name: "googlebot",
          content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        { property: "og:site_name", content: SITE_NAME },
        { property: "og:locale", content: "en_NG" },
        { property: "og:url", content: SITE_URL },
        { property: "og:image", content: OG_IMAGE },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: "GoGuard school management and child safety platform" },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: OG_IMAGE },
      ],
      links: [
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700;12..96,800&family=Geist:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap",
        },
        {
          rel: "stylesheet",
          href: appCss,
        },
        { rel: "icon", href: "/favicon.ico", sizes: "any" },
        { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
        { rel: "icon", href: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
        { rel: "icon", href: "/favicon-48x48.png", type: "image/png", sizes: "48x48" },
        { rel: "icon", href: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
        { rel: "icon", href: "/favicon-192x192.png", type: "image/png", sizes: "192x192" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
        { rel: "manifest", href: manifestHref },
      ],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify(structuredData),
        },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/**
 * A signed-in bus or gate login never lands on the public front page. A
 * home-screen icon saved before those apps had their own sign-in may still
 * start at "/", so send that phone straight to its own app instead.
 */
function PhoneAppFrontPageRedirect() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });

  useEffect(() => {
    if (pathname !== "/" || !isBackendConfigured()) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session || cancelled) return;
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.session.user.id);
      if (cancelled) return;
      const has = (role: string) => !!roles?.some((r) => r.role === role);
      const isAdmin = has("admin");
      if (isAdmin) return;
      if (has("bus")) navigate({ to: "/bus-app", replace: true });
      else if (has("guard")) navigate({ to: "/gate-scanner", replace: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [pathname, navigate]);

  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    // A password reset link that lands on the front page (because the mail
    // service falls back to the site address) still has to open the reset
    // screen, tokens and all, instead of the marketing page.
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/reset-password")) {
      const search = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const recovery =
        search.get("type") === "recovery" || hash.get("type") === "recovery";
      if (recovery)
        window.location.replace(
          `/reset-password${window.location.search}${window.location.hash}`,
        );
    }
    // A build without backend keys still renders the public pages; there is no
    // session to watch, so skip the auth bootstrap instead of throwing.
    if (!isBackendConfigured()) return;
    // End sign-ins that weren't kept (browser was closed) or are past 30 days.
    if (sessionShouldEnd()) {
      clearRememberChoice();
      void supabase.auth.signOut({ scope: "local" });
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") clearRememberChoice();
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <PhoneAppFrontPageRedirect />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" richColors />
      <CookieConsent />
    </QueryClientProvider>
  );
}

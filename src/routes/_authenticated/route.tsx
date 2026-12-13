import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      const path = location?.pathname ?? "";
      // The bus phone must sign in on its own screen. Sending it to /auth would
      // leave the app's /bus-app scope, so the saved icon would open the site.
      if (path === "/bus-app" || path.startsWith("/bus-app/"))
        throw redirect({ to: "/bus-app/signin", search: {}, replace: true });
      const app =
        path.startsWith("/gate-scanner") || path.startsWith("/scanner") ? "guard" : undefined;
      throw redirect({ to: "/auth", search: app ? { app } : {} });
    }
    return { user: data.user };
  },
  component: () => <Outlet />,
});

import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      const path = location?.pathname ?? "";
      const app = path.startsWith("/bus")
        ? "bus"
        : path.startsWith("/gate-scanner") || path.startsWith("/scanner")
          ? "guard"
          : undefined;
      throw redirect({ to: "/auth", search: app ? { app } : {} });
    }
    return { user: data.user };
  },
  component: () => <Outlet />,
});

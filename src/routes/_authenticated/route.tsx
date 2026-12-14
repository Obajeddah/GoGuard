import { useEffect } from "react";
import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { phoneAppForPath } from "@/lib/app-scope";
import { GoGuardLoader } from "@/components/goguard-loader";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // A signed-out phone app is sent to its own sign-in after mounting rather
  // than redirecting during hydration. Redirecting mid-render left the saved
  // bus and scanner apps with a broken first frame on some phones.
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      const app = phoneAppForPath(location?.pathname ?? "");
      if (app === "bus") return { user: null, phoneSignIn: "/bus-app/signin" as const };
      if (app === "guard") return { user: null, phoneSignIn: "/gate-scanner/signin" as const };
      throw redirect({ to: "/auth" });
    }
    return { user: data.user, phoneSignIn: null };
  },
  component: AuthenticatedOutlet,
});

function AuthenticatedOutlet() {
  const { phoneSignIn } = Route.useRouteContext();
  const navigate = useNavigate();

  useEffect(() => {
    if (!phoneSignIn) return;
    navigate({ to: phoneSignIn, replace: true });
  }, [phoneSignIn, navigate]);

  if (phoneSignIn) {
    return (
      <div className="dark flex min-h-screen items-center justify-center bg-background text-foreground">
        <GoGuardLoader className="size-7 text-muted-foreground" />
      </div>
    );
  }

  return <Outlet />;
}

import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Team accounts now live in Settings, so the old page sends every link there
 * instead of showing a second copy of the same screen.
 */
export const Route = createFileRoute("/_authenticated/team")({
  beforeLoad: () => {
    throw redirect({ to: "/settings", hash: "team" });
  },
  component: () => null,
});

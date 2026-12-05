import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The partner dashboard lives at /growth/dashboard. Verification and invitation
 * emails sent before that move point here, so this route forwards them instead
 * of showing a 404.
 */
export const Route = createFileRoute("/partner")({
  beforeLoad: () => {
    throw redirect({ to: "/growth/dashboard", replace: true });
  },
});

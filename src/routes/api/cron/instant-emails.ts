import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/cron/instant-emails")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        // Call the plain drain function, not the server function: a server
        // function needs request context that this route handler does not have.
        const { processInstantEmailQueueNow } = await import("@/lib/instant-email.server");
        try {
          const result = await processInstantEmailQueueNow({
            siteUrl: new URL(request.url).origin,
            batchSize: 50,
          });
          return Response.json(result);
        } catch (error) {
          console.error("[cron] instant-emails failed", error);
          return Response.json(
            { error: error instanceof Error ? error.message : "instant email drain failed" },
            { status: 500 },
          );
        }
      },
    },
  },
});

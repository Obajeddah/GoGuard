import { createFileRoute } from "@tanstack/react-router";

/**
 * The only Guard endpoint that streams.
 *
 * Authentication is a Supabase bearer token, checked on the server. The route
 * sits outside the signed-in layout so the response can be a raw SSE stream
 * rather than a server-function envelope. Netlify streams this response; the
 * client reads it incrementally.
 */
export const Route = createFileRoute("/api/intelligence/stream")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { guardStream } = await import("@/lib/intelligence/chat.server");
        return guardStream(request);
      },
    },
  },
});

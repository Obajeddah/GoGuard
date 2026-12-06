import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/cron/send-emails")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        const origin = new URL(request.url).origin;
        const { sendPendingEmails } = await import("@/lib/email-dispatch.server");
        const result = await sendPendingEmails(origin);
        // A school on a Pro trial hears once, a few days before it ends.
        const { sendTrialReminders } = await import("@/lib/trial-reminder.server");
        const trials = await sendTrialReminders(origin);

        // Guard conversations follow the retention window set in the
        // Intelligence dashboard. A missing table must not stop email delivery.
        let intelligencePurged = 0;
        try {
          const [{ loadSettings }, { purgeExpiredConversations }] = await Promise.all([
            import("@/lib/intelligence/store.server"),
            import("@/lib/intelligence/admin.server"),
          ]);
          const settings = await loadSettings();
          intelligencePurged = await purgeExpiredConversations(settings.retentionDays);
        } catch {
          intelligencePurged = 0;
        }

        // Queue depth in the response, so a monitor can alert on a growing
        // backlog even when the endpoint itself keeps returning 200. Only the
        // kinds this sender mails are counted: school notes and parent
        // messages are inbox-only rows that stay unhandled by design.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deliverableNoticeKinds } = await import("@/lib/email-dispatch.server");
        const [gate, notices, emergencies] = await Promise.all([
          supabaseAdmin
            .from("gate_logs")
            .select("id", { count: "exact", head: true })
            .is("emailed_at", null),
          supabaseAdmin
            .from("transport_notices")
            .select("id", { count: "exact", head: true })
            .is("emailed_at", null)
            .in("kind", deliverableNoticeKinds),
          supabaseAdmin
            .from("bus_emergencies")
            .select("id", { count: "exact", head: true })
            .is("emailed_at", null),
        ]);

        return Response.json({
          ...result,
          trialReminders: trials.sent,
          intelligencePurged,
          pending: {
            gate: gate.count ?? 0,
            notices: notices.count ?? 0,
            emergencies: emergencies.count ?? 0,
          },
        });
      },
    },
  },
});

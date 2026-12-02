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

        return Response.json({ ...result, trialReminders: trials.sent, intelligencePurged });
      },
    },
  },
});

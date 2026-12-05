import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { FamilyInbox } from "@/components/family-inbox";

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({
    meta: [
      { title: "Inbox · GoGuard" },
      {
        name: "description",
        content: "Messages from parents and replies from the school office.",
      },
    ],
  }),
  component: () => (
    <AppShell adminOnly>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Inbox</h1>
          <p className="text-sm text-muted-foreground">
            Messages parents send from their app, and the school's replies.
          </p>
        </div>
        <FamilyInbox />
      </div>
    </AppShell>
  ),
});
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listFraudFlaggedAcquisitions, resolveFraudFlag } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/growth/admin/fraud")({
  head: () =>
    pageSeo({
      title: "Fraud review · GoGuard",
      description: "Review flagged school acquisitions.",
      path: "/growth/admin/fraud",
      noindex: true,
    }),
  component: AdminFraud,
});

interface Flagged {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  school_name: string;
  pipeline_stage: string;
  status: string;
  fraud_reason: string | null;
  ip_address: string | null;
  device_fingerprint: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  created_at: string;
}

function AdminFraud() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listFraudFlaggedAcquisitions);
  const resolveFn = useServerFn(resolveFraudFlag);

  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: flagged, isLoading } = useQuery<Flagged[]>({
    queryKey: ["admin-fraud"],
    queryFn: async () => {
      try {
        return (await listFn()) as Flagged[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleResolve = async (id: string) => {
    setBusy(id);
    try {
      await resolveFn({ data: { acquisitionId: id, resolution: resolutions[id] || "Reviewed and cleared" } });
      queryClient.invalidateQueries({ queryKey: ["admin-fraud"] });
    } catch (e) {
      console.error("Resolve failed", e);
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const list = flagged ?? [];

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Fraud review</h1>
            <p className="mt-2 text-muted-foreground">
              Acquisitions flagged by automated safeguards.
            </p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <div className="mt-8 space-y-4">
          {list.map((f) => (
            <div key={f.id} className="rounded-xl border bg-card p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-semibold">{f.school_name}</p>
                  <p className="text-sm text-muted-foreground">
                    {f.marketer_name} ({f.marketer_code})
                  </p>
                  <p className="mt-2 text-sm text-destructive">
                    Reason: {f.fraud_reason ?? "—"}
                  </p>
                  <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                    <span>Stage: {f.pipeline_stage}</span>
                    <span>Status: {f.status}</span>
                    <span>IP: {f.ip_address ?? "—"}</span>
                    <span>Device: {f.device_fingerprint ?? "—"}</span>
                    <span>
                      GPS: {f.gps_lat != null && f.gps_lng != null ? `${f.gps_lat}, ${f.gps_lng}` : "— (not conclusive proof)"}
                    </span>
                    <span>Created: {new Date(f.created_at).toLocaleString("en-NG")}</span>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-2">
                <Input
                  className="h-8 flex-1 text-xs"
                  placeholder="Resolution note"
                  value={resolutions[f.id] ?? ""}
                  onChange={(e) =>
                    setResolutions((prev) => ({ ...prev, [f.id]: e.target.value }))
                  }
                />
                <Button
                  size="sm"
                  onClick={() => handleResolve(f.id)}
                  disabled={busy === f.id}
                >
                  {busy === f.id ? "Resolving…" : "Resolve / clear flag"}
                </Button>
              </div>
            </div>
          ))}
          {list.length === 0 && (
            <p className="text-muted-foreground">No flagged acquisitions. 🎉</p>
          )}
        </div>
      </div>
    </div>
  );
}
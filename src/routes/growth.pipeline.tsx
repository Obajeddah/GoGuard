import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  getMarketerProfile,
  createSchoolAcquisition,
  listMySchoolAcquisitions,
  updateSchoolAcquisitionStage,
  listTerritories,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/growth/pipeline")({
  head: () =>
    pageSeo({
      title: "School pipeline · GoGuard",
      description: "Track your school acquisition pipeline.",
      path: "/growth/pipeline",
      noindex: true,
    }),
  component: GrowthPipeline,
});

const STAGES = [
  "lead_identified",
  "contacted",
  "demo_scheduled",
  "demo_done",
  "proposal_sent",
  "negotiation",
  "verbal_commit",
  "registered",
  "payment_received",
  "onboarded",
  "active",
];

function stageLabel(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

interface Acq {
  id: string;
  school_name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  territory_id: string | null;
  territory_name: string | null;
  pipeline_stage: string;
  status: string;
  notes: string | null;
  is_duplicate: boolean;
  fraud_flag: boolean;
  fraud_reason: string | null;
  commission_naira: number | null;
  commission_status: string | null;
  created_at: string;
  updated_at: string;
}

function GrowthPipeline() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getProfile = useServerFn(getMarketerProfile);
  const createFn = useServerFn(createSchoolAcquisition);
  const listFn = useServerFn(listMySchoolAcquisitions);
  const updateStageFn = useServerFn(updateSchoolAcquisitionStage);
  const listTerrFn = useServerFn(listTerritories);

  const [schoolName, setSchoolName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [territoryId, setTerritoryId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: profile } = useQuery({
    queryKey: ["marketer-profile"],
    queryFn: async () => {
      try {
        return await getProfile();
      } catch {
        return null;
      }
    },
    enabled: !!session,
  });

  interface Territory {
    id: string;
    name: string;
  }
  const { data: territories } = useQuery<Territory[]>({
    queryKey: ["territories"],
    queryFn: async () => {
      try {
        return (await listTerrFn()) as Territory[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: acquisitions, isLoading } = useQuery({
    queryKey: ["my-acquisitions"],
    queryFn: async (): Promise<Acq[]> => {
      try {
        return (await listFn()) as Acq[];
      } catch {
        return [];
      }
    },
    enabled: !!session && !!profile,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await createFn({
        data: {
          schoolName: schoolName.trim(),
          contactName: contactName.trim() || undefined,
          contactEmail: contactEmail.trim() || "",
          contactPhone: contactPhone.trim() || undefined,
          territoryId: territoryId || "",
          notes: notes.trim() || undefined,
        },
      });
      setMsg(res.isDuplicate ? "Created (flagged as possible duplicate)." : "Lead created.");
      setSchoolName("");
      setContactName("");
      setContactEmail("");
      setContactPhone("");
      setTerritoryId("");
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["my-acquisitions"] });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to create lead.");
    } finally {
      setBusy(false);
    }
  };

  const handleStageChange = async (id: string, stage: string) => {
    try {
      await updateStageFn({ data: { id, stage } });
      queryClient.invalidateQueries({ queryKey: ["my-acquisitions"] });
    } catch (e) {
      console.error("Stage update failed", e);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">School pipeline</h1>
            <p className="mt-2 text-muted-foreground">
              Track schools you're acquiring through the 11-stage pipeline.
            </p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
            Back to dashboard
          </Button>
        </div>

        {/* Create lead form */}
        <div className="mt-8 rounded-xl border bg-card p-6">
          <h2 className="text-xl font-bold">Add a school lead</h2>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleCreate}>
            <div className="sm:col-span-2">
              <Label htmlFor="schoolName">School name</Label>
              <Input
                id="schoolName"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="contactName">Contact name</Label>
              <Input
                id="contactName"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="contactEmail">Contact email</Label>
              <Input
                id="contactEmail"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="contactPhone">Contact phone</Label>
              <Input
                id="contactPhone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="territory">Territory</Label>
              <Select value={territoryId} onValueChange={setTerritoryId}>
                <SelectTrigger id="territory">
                  <SelectValue placeholder="Select territory" />
                </SelectTrigger>
                <SelectContent>
                  {(territories ?? []).map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy || !schoolName.trim()}>
                {busy ? "Adding…" : "Add lead"}
              </Button>
              {msg && <p className="mt-2 text-sm text-muted-foreground">{msg}</p>}
            </div>
          </form>
        </div>

        {/* Pipeline list */}
        <div className="mt-8 space-y-4">
          {(acquisitions ?? []).length === 0 && (
            <p className="text-muted-foreground">No school leads yet.</p>
          )}
          {(acquisitions ?? []).map((a) => (
            <div key={a.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{a.school_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.contact_name ?? "—"} · {a.contact_email ?? "—"} · {a.contact_phone ?? "—"}
                  </p>
                  {a.territory_name && (
                    <p className="text-xs text-muted-foreground">Territory: {a.territory_name}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {a.is_duplicate && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      Duplicate
                    </span>
                  )}
                  {a.fraud_flag && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">
                      Fraud flag
                    </span>
                  )}
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                    {stageLabel(a.pipeline_stage)}
                  </span>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Select
                  value={a.pipeline_stage}
                  onValueChange={(v) => handleStageChange(a.id, v)}
                >
                  <SelectTrigger className="h-8 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAGES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {stageLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {a.notes && <p className="text-xs text-muted-foreground">{a.notes}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  listAllSchoolAcquisitions,
  updateSchoolAcquisition,
  listMarketers,
} from "@/lib/marketer.functions";
import { toCsv, downloadCsv } from "@/lib/csv";
import type { Sheet } from "write-excel-file/browser";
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

export const Route = createFileRoute("/growth/admin/acquisitions")({
  head: () =>
    pageSeo({
      title: "School acquisitions · GoGuard",
      description: "Admin view of school acquisition pipeline.",
      path: "/growth/admin/acquisitions",
      noindex: true,
    }),
  component: AcquisitionsPage,
});

interface Acq {
  id: string;
  marketer_id: string;
  marketer_name: string;
  marketer_code: string;
  marketer_email: string;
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
  duplicate_of_id: string | null;
  fraud_flag: boolean;
  fraud_reason: string | null;
  commission_naira: number | null;
  commission_status: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  created_at: string;
  updated_at: string;
}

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

function AcquisitionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listFn = useServerFn(listAllSchoolAcquisitions);
  const updateFn = useServerFn(updateSchoolAcquisition);
  const listMarketersFn = useServerFn(listMarketers);

  const [statusFilter, setStatusFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [marketerFilter, setMarketerFilter] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState<Record<string, string>>({});
  const [editCommission, setEditCommission] = useState<Record<string, string>>({});

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  interface MarketerRow {
    id: string;
    full_name: string;
  }
  const { data: marketers } = useQuery<MarketerRow[]>({
    queryKey: ["admin-marketers", "all"],
    queryFn: async () => {
      try {
        return (await listMarketersFn({ data: { status: "all" } })) as MarketerRow[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: rows, isLoading } = useQuery({
    queryKey: ["admin-acquisitions", statusFilter, stageFilter, marketerFilter],
    queryFn: async (): Promise<Acq[]> => {
      const result = await listFn({
        data: {
          status: statusFilter as "all" | "open" | "won" | "lost" | "duplicate" | "disputed",
          stage: stageFilter,
          marketerId: marketerFilter === "all" ? undefined : marketerFilter,
        },
      });
      return (result ?? []) as Acq[];
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  const handleStageChange = async (id: string, stage: string) => {
    setBusy(id);
    try {
      await updateFn({ data: { id, pipelineStage: stage } });
      queryClient.invalidateQueries({ queryKey: ["admin-acquisitions"] });
    } catch (e) {
      console.error("Update failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    setBusy(id);
    try {
      await updateFn({ data: { id, status: status as "open" | "won" | "lost" | "duplicate" | "disputed" } });
      queryClient.invalidateQueries({ queryKey: ["admin-acquisitions"] });
    } catch (e) {
      console.error("Update failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleFraudToggle = async (id: string, flag: boolean) => {
    setBusy(id);
    try {
      await updateFn({ data: { id, fraudFlag: flag } });
      queryClient.invalidateQueries({ queryKey: ["admin-acquisitions"] });
    } catch (e) {
      console.error("Update failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveNotes = async (id: string) => {
    setBusy(id);
    try {
      await updateFn({ data: { id, notes: editNotes[id] ?? "" } });
      queryClient.invalidateQueries({ queryKey: ["admin-acquisitions"] });
    } catch (e) {
      console.error("Update failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveCommission = async (id: string) => {
    setBusy(id);
    try {
      const val = editCommission[id];
      await updateFn({
        data: { id, commissionNaira: val ? Number(val) : undefined, commissionStatus: "approved" },
      });
      queryClient.invalidateQueries({ queryKey: ["admin-acquisitions"] });
    } catch (e) {
      console.error("Update failed", e);
    } finally {
      setBusy(null);
    }
  };

  const handleExportCsv = () => {
    const data = (rows ?? []).map((r) => ({
      id: r.id,
      marketer: r.marketer_name,
      marketer_code: r.marketer_code,
      marketer_email: r.marketer_email,
      school_name: r.school_name,
      contact_name: r.contact_name,
      contact_email: r.contact_email,
      contact_phone: r.contact_phone,
      territory: r.territory_name,
      pipeline_stage: r.pipeline_stage,
      status: r.status,
      is_duplicate: r.is_duplicate,
      fraud_flag: r.fraud_flag,
      fraud_reason: r.fraud_reason,
      commission_naira: r.commission_naira,
      commission_status: r.commission_status,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));
    const csv = toCsv(data);
    downloadCsv("school-acquisitions.csv", csv);
  };

  const handleExportXlsx = async () => {
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    const data = (rows ?? []).map((r) => ({
      marketer: r.marketer_name,
      marketer_code: r.marketer_code,
      school_name: r.school_name,
      territory: r.territory_name,
      pipeline_stage: r.pipeline_stage,
      status: r.status,
      fraud_flag: r.fraud_flag,
      commission_naira: r.commission_naira,
      created_at: r.created_at,
    }));
    const header = Object.keys(data[0] ?? {});
    const sheet: Sheet<Blob> = {
      sheet: "Acquisitions",
      columns: header.map(() => ({ width: 20 })),
      data: [
        header.map((h) => ({ value: h, fontWeight: "bold" as const })),
        ...data.map((r) => header.map((h) => {
          const v = (r as Record<string, unknown>)[h];
          if (v === null || v === undefined) return null;
          return { value: v as string | number | boolean | Date };
        })),
      ],
    };
    const blob = await writeXlsxFile([sheet]).toBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "school-acquisitions.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  if (isLoading) {
    return (
      <div className="relative flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold">School acquisitions</h1>
            <p className="mt-2 text-muted-foreground">
              Single acquisition table across all Growth Partners.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Button variant="outline" onClick={handleExportXlsx}>
              Export Excel
            </Button>
            <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
              Back to admin
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-6 flex flex-wrap gap-3">
          <div>
            <Label className="text-xs">Status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["all", "open", "won", "lost", "duplicate", "disputed"].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Stage</Label>
            <Select value={stageFilter} onValueChange={setStageFilter}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">all</SelectItem>
                {STAGES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {stageLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Marketer</Label>
            <Select value={marketerFilter} onValueChange={setMarketerFilter}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {(marketers ?? []).map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Table */}
        <div className="mt-6 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="py-3 px-4 text-left font-medium">Marketer</th>
                <th className="py-3 px-4 text-left font-medium">School</th>
                <th className="py-3 px-4 text-left font-medium">Contact</th>
                <th className="py-3 px-4 text-left font-medium">Territory</th>
                <th className="py-3 px-4 text-left font-medium">Stage</th>
                <th className="py-3 px-4 text-left font-medium">Status</th>
                <th className="py-3 px-4 text-left font-medium">Fraud</th>
                <th className="py-3 px-4 text-left font-medium">Commission</th>
                <th className="py-3 px-4 text-left font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-3 px-4">
                    <div className="font-medium">{r.marketer_name}</div>
                    <div className="text-xs text-muted-foreground">{r.marketer_code}</div>
                  </td>
                  <td className="py-3 px-4 font-medium">{r.school_name}</td>
                  <td className="py-3 px-4 text-xs">
                    <div>{r.contact_name ?? "-"}</div>
                    <div>{r.contact_email ?? "-"}</div>
                    <div>{r.contact_phone ?? "-"}</div>
                  </td>
                  <td className="py-3 px-4">{r.territory_name ?? "-"}</td>
                  <td className="py-3 px-4">
                    <Select
                      value={r.pipeline_stage}
                      onValueChange={(v) => handleStageChange(r.id, v)}
                      disabled={busy === r.id}
                    >
                      <SelectTrigger className="h-8 w-40 text-xs">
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
                  </td>
                  <td className="py-3 px-4">
                    <Select
                      value={r.status}
                      onValueChange={(v) => handleStatusChange(r.id, v)}
                      disabled={busy === r.id}
                    >
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["open", "won", "lost", "duplicate", "disputed"].map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant={r.fraud_flag ? "destructive" : "outline"}
                        onClick={() => handleFraudToggle(r.id, !r.fraud_flag)}
                        disabled={busy === r.id}
                      >
                        {r.fraud_flag ? "Flagged" : "Flag"}
                      </Button>
                    </div>
                    {r.fraud_reason && (
                      <p className="mt-1 text-xs text-muted-foreground">{r.fraud_reason}</p>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1">
                      <Input
                        className="h-8 w-24 text-xs"
                        placeholder="₦ amount"
                        value={editCommission[r.id] ?? (r.commission_naira ?? "")}
                        onChange={(e) =>
                          setEditCommission((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSaveCommission(r.id)}
                        disabled={busy === r.id}
                      >
                        Save
                      </Button>
                    </div>
                    {r.commission_status && (
                      <p className="mt-1 text-xs text-muted-foreground">{r.commission_status}</p>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="space-y-2">
                      <Textarea
                        className="h-16 w-40 text-xs"
                        placeholder="Notes"
                        value={editNotes[r.id] ?? (r.notes ?? "")}
                        onChange={(e) =>
                          setEditNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSaveNotes(r.id)}
                        disabled={busy === r.id}
                      >
                        Save notes
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {(rows ?? []).length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-muted-foreground">
                    No acquisitions found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

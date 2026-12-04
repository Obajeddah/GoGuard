import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { listTerritories, listAllSchoolAcquisitions } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";

import "leaflet/dist/leaflet.css";

export const Route = createFileRoute("/growth/admin/territories")({
  head: () =>
    pageSeo({
      title: "Territories · GoGuard",
      description: "Territory map and management.",
      path: "/growth/admin/territories",
      noindex: true,
    }),
  component: AdminTerritories,
});

interface Territory {
  id: string;
  name: string;
  state: string;
  lga: string | null;
  center_lat: number | null;
  center_lng: number | null;
  is_active: boolean;
}

interface Acquisition {
  id: string;
  school_name: string;
  gps_lat: number | null;
  gps_lng: number | null;
  pipeline_stage: string;
  territory_id: string | null;
}

function AdminTerritories() {
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<any>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const listTerrFn = useServerFn(listTerritories);
  const listAcqFn = useServerFn(listAllSchoolAcquisitions);

  const { data: territories } = useQuery<Territory[]>({
    queryKey: ["territories"],
    queryFn: async () => {
      try {
        return (await listTerrFn()) as unknown as Territory[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  const { data: acquisitions } = useQuery<Acquisition[]>({
    queryKey: ["admin-acquisitions", "all"],
    queryFn: async () => {
      try {
        return (await listAcqFn({ data: {} })) as unknown as Acquisition[];
      } catch {
        return [];
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

  useEffect(() => {
    if (!mapRef.current) return;
    if (mapInstance.current) return;
    let cancelled = false;

    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapRef.current) return;

      const map = L.map(mapRef.current).setView([6.5244, 3.3792], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);
      mapInstance.current = map;

      const terrs = territories ?? [];
      terrs.forEach((t) => {
        if (t.center_lat != null && t.center_lng != null) {
          L.circle([t.center_lat, t.center_lng], {
            radius: 3000,
            color: "#3b82f6",
            fillOpacity: 0.15,
          })
            .bindPopup(`<strong>${t.name}</strong><br/>${t.lga ?? ""}, ${t.state}`)
            .addTo(map);
          L.marker([t.center_lat, t.center_lng])
            .bindPopup(`<strong>${t.name}</strong>`)
            .addTo(map);
        }
      });

      const acqs = acquisitions ?? [];
      acqs.forEach((a) => {
        if (a.gps_lat != null && a.gps_lng != null) {
          L.circleMarker([a.gps_lat, a.gps_lng], {
            radius: 6,
            color: "#ef4444",
            fillColor: "#ef4444",
            fillOpacity: 0.8,
          })
            .bindPopup(`<strong>${a.school_name}</strong><br/>Stage: ${a.pipeline_stage}`)
            .addTo(map);
        }
      });
    })();

    return () => {
      cancelled = true;
      if (mapInstance.current) {
        mapInstance.current.remove();
        mapInstance.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, territories, acquisitions]);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Territories</h1>
            <p className="mt-2 text-muted-foreground">
              Map of seeded territories (blue) and school acquisition pins (red).
            </p>
          </div>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/admin" })}>
            Back to admin
          </Button>
        </div>

        <div className="mt-8 rounded-xl border overflow-hidden">
          <div ref={mapRef} style={{ height: "600px", width: "100%" }} />
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(territories ?? []).map((t) => (
            <div key={t.id} className="rounded-xl border bg-card p-4">
              <p className="font-semibold">{t.name}</p>
              <p className="text-sm text-muted-foreground">
                {t.lga}, {t.state}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t.is_active ? "Active" : "Inactive"}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
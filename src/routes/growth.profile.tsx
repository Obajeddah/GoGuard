import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import {
  getMarketerProfile,
  getMarketerPhotoUrl,
  updateMarketerProfile,
  uploadMarketerPhoto,
} from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocationPicker } from "@/components/location-picker";
import { PhotoPicker } from "@/components/photo-picker";
import { LAGOS_LOCATIONS } from "@/lib/lagos-locations";

export const Route = createFileRoute("/growth/profile")({
  head: () =>
    pageSeo({
      title: "Edit profile · GoGuard Partner",
      description: "Edit your Growth Partner profile.",
      path: "/growth/profile",
      noindex: true,
    }),
  component: GrowthProfile,
});

function GrowthProfile() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const getProfile = useServerFn(getMarketerProfile);
  const getPhotoUrl = useServerFn(getMarketerPhotoUrl);
  const updateProfile = useServerFn(updateMarketerProfile);
  const uploadPhoto = useServerFn(uploadMarketerPhoto);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [stateVal, setStateVal] = useState("");
  const [lga, setLga] = useState("");
  const [territory, setTerritory] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  const { data: session, isLoading: sessionLoading } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: photo } = useQuery({
    queryKey: ["marketer-photo"],
    queryFn: async () => {
      try {
        return await getPhotoUrl();
      } catch {
        return { url: null as string | null };
      }
    },
    enabled: !!session,
  });

  useEffect(() => {
    if (photo?.url) setPhotoPreview(photo.url);
  }, [photo?.url]);

  const handlePhotoChange = async (dataUrl: string | null) => {
    if (!dataUrl) return;
    setPhotoPreview(dataUrl);
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await uploadPhoto({ data: { photo: dataUrl } });
      queryClient.invalidateQueries({ queryKey: ["marketer-photo"] });
      queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const { data: profile, isLoading } = useQuery({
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

  useEffect(() => {
    if (!sessionLoading && !session) navigate({ to: "/growth/login" });
  }, [sessionLoading, session, navigate]);

  useEffect(() => {
    if (profile) {
      const p = profile as Record<string, unknown>;
      setFullName((p["full_name"] as string) ?? "");
      setPhone((p["phone"] as string) ?? "");
      setWhatsapp((p["whatsapp"] as string) ?? "");
      setAddress((p["residential_address"] as string) ?? "");
      setStateVal((p["state"] as string) ?? "");
      setLga((p["lga"] as string) ?? "");
      setTerritory((p["preferred_territory"] as string) ?? "");
    }
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfile({
        data: {
          fullName,
          phone,
          whatsapp,
          residentialAddress: address,
          state: stateVal,
          lga,
          preferredTerritory: territory,
        },
      });
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update profile.");
    } finally {
      setBusy(false);
    }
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
      <div className="mx-auto max-w-2xl px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold">Edit profile</h1>
          <Button variant="outline" onClick={() => navigate({ to: "/growth/dashboard" })}>
            Back to dashboard
          </Button>
        </div>
        <p className="mt-2 text-muted-foreground">
          Update your contact details and bank information.
        </p>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div>
              <Label>Profile photo</Label>
              <div className="mt-2 flex items-center gap-4">
                <PhotoPicker
                  value={photoPreview}
                  onChange={handlePhotoChange}
                  label="Add photo"
                  className="size-24 rounded-full"
                />
                <p className="text-sm text-muted-foreground">
                  A clear photo of your face. This is the picture shown on your partner dashboard.
                </p>
              </div>
              {photoBusy && <p className="mt-1 text-sm text-muted-foreground">Uploading...</p>}
              {photoError && (
                <p className="mt-1 text-sm text-destructive">{photoError}</p>
              )}
            </div>
            <div>
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="whatsapp">WhatsApp</Label>
              <Input id="whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="address">Residential address</Label>
              <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="state">State</Label>
                <Input id="state" value={stateVal} onChange={(e) => setStateVal(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="lga">LGA / area</Label>
                <LocationPicker id="lga" value={lga} onChange={setLga} options={LAGOS_LOCATIONS} placeholder="Select or type an LGA / area" />
              </div>
            </div>
            <div>
              <Label htmlFor="territory">Preferred territory</Label>
              <LocationPicker id="territory" value={territory} onChange={setTerritory} options={LAGOS_LOCATIONS} placeholder="Select or type a territory" />
            </div>
          </div>

          <div className="space-y-2 border-t pt-6">
            <h2 className="text-lg font-semibold">Bank details</h2>
            <p className="text-sm text-muted-foreground">
              Your payout bank account is added and verified in Wallet, where the account name is
              checked against your profile name. Use the full name above so the check passes.
            </p>
            <Button asChild variant="outline">
              <Link to="/growth/wallet">Manage bank account in Wallet</Link>
            </Button>
          </div>

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
          )}
          {saved && (
            <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
              Profile updated successfully.
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </div>
    </div>
  );
}
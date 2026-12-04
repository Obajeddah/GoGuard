import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { getMarketerProfile, updateMarketerProfile, uploadMarketerPhoto } from "@/lib/marketer.functions";
import { pageSeo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocationPicker } from "@/components/location-picker";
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
  const updateProfile = useServerFn(updateMarketerProfile);
  const uploadPhoto = useServerFn(uploadMarketerPhoto);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [address, setAddress] = useState("");
  const [stateVal, setStateVal] = useState("");
  const [lga, setLga] = useState("");
  const [territory, setTerritory] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["supabase-session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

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
    if (!session) navigate({ to: "/growth/login" });
  }, [session, navigate]);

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
      setBankName((p["bank_name"] as string) ?? "");
      setBankAccountNumber((p["bank_account_number"] as string) ?? "");
      setBankAccountName((p["bank_account_name"] as string) ?? "");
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
          bankName,
          bankAccountNumber,
          bankAccountName,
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
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Edit profile</h1>
          <Button variant="outline" onClick={() => navigate({ to: "/partner" })}>
            Back to dashboard
          </Button>
        </div>
        <p className="mt-2 text-muted-foreground">
          Update your contact details and bank information.
        </p>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div>
              <Label htmlFor="photo">Profile photo</Label>
              <input
                id="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setPhotoBusy(true);
                  setPhotoError(null);
                  try {
                    const reader = new FileReader();
                    const dataUrl = await new Promise<string>((resolve, reject) => {
                      reader.onload = () => resolve(reader.result as string);
                      reader.onerror = reject;
                      reader.readAsDataURL(file);
                    });
                    await uploadPhoto({ data: { photo: dataUrl } });
                    queryClient.invalidateQueries({ queryKey: ["marketer-profile"] });
                  } catch (err) {
                    setPhotoError(err instanceof Error ? err.message : "Upload failed.");
                  } finally {
                    setPhotoBusy(false);
                  }
                }}
                disabled={photoBusy}
                className="mt-1 block w-full text-sm"
              />
              {photoBusy && <p className="mt-1 text-sm text-muted-foreground">Uploading…</p>}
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

          <div className="space-y-4 border-t pt-6">
            <h2 className="text-lg font-semibold">Bank details</h2>
            <p className="text-sm text-muted-foreground">
              Used for commission payouts. Only you and authorized finance admins can see these.
            </p>
            <div>
              <Label htmlFor="bankName">Bank name</Label>
              <Input id="bankName" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="bankAccountNumber">Account number</Label>
              <Input
                id="bankAccountNumber"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="bankAccountName">Account name</Label>
              <Input
                id="bankAccountName"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value)}
              />
            </div>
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
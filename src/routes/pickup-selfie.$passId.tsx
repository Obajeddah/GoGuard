import { GoGuardLoader } from "@/components/goguard-loader";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { format } from "date-fns";
import { Camera, CheckCircle2, ShieldAlert, UserRound } from "lucide-react";
import { toast } from "sonner";

import { getPickupSelfieRequest, submitPickupSelfie } from "@/lib/parent-app.functions";
import { resizeImageToDataUrl } from "@/lib/image";
import { GateMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const searchSchema = z.object({ t: z.string().min(10) });

export const Route = createFileRoute("/pickup-selfie/$passId")({
  validateSearch: searchSchema,
  loader: ({ params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.passId)) throw notFound();
    return { passId: params.passId };
  },
  head: () => ({
    meta: [
      { title: "Take your photo · GoGuard" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#1d3a30" },
    ],
  }),
  component: PickupSelfiePage,
});

function PickupSelfiePage() {
  const { passId } = Route.useLoaderData();
  const { t } = Route.useSearch();
  const request = useServerFn(getPickupSelfieRequest);
  const submit = useServerFn(submitPickupSelfie);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const query = useQuery({
    queryKey: ["pickup-selfie", passId, t],
    queryFn: () => request({ data: { passId, token: t } }),
    retry: false,
  });

  async function onFile(file: File) {
    try {
      setPhoto(await resizeImageToDataUrl(file, 720));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That photo couldn't be read.");
    }
  }

  async function onSend() {
    if (!photo) return;
    setBusy(true);
    try {
      await submit({ data: { passId, token: t, photo } });
      setSent(true);
      toast.success("Photo sent. The parent will check it now.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (query.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <GoGuardLoader className="size-7 text-primary" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <ShieldAlert className="mx-auto size-10 text-destructive" />
        <h1 className="mt-4 text-xl font-bold">This link can't be used</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {query.error instanceof Error ? query.error.message : "Ask the parent for a new link."}
        </p>
      </div>
    );
  }

  const data = query.data;

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-md space-y-4">
        <div className="text-center">
          <GateMark className="mx-auto size-9" />
          <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
            {data.orgName}
          </p>
        </div>

        <Card>
          <CardContent className="space-y-3 pt-6">
            <h1 className="text-2xl font-bold">{data.collectorName}, take your photo</h1>
            <p className="text-sm text-muted-foreground">
              You are collecting <span className="font-medium text-foreground">{data.childName}</span>.
              The parent will see this photo and approve it before the pass works. The pass ends{" "}
              {format(new Date(data.expiresAt), "h:mm a")}.
            </p>

            {sent || data.hasSelfie ? (
              <div className="rounded-2xl bg-green-50 p-4 text-center text-green-900">
                <CheckCircle2 className="mx-auto size-8" />
                <p className="mt-2 font-semibold">Photo received</p>
                <p className="text-sm">
                  Waiting for {data.childName}'s parent to approve it. You can close this page.
                </p>
              </div>
            ) : data.problem ? (
              <div className="rounded-2xl bg-destructive/10 p-3 text-sm">
                <ShieldAlert className="mr-1 inline size-4" /> {data.problem}
              </div>
            ) : (
              <>
                <div className="flex justify-center">
                  {photo ? (
                    <img
                      src={photo}
                      alt="Your photo"
                      className="size-40 rounded-3xl object-cover ring-2 ring-primary/30"
                    />
                  ) : (
                    <div className="flex size-40 items-center justify-center rounded-3xl bg-muted">
                      <UserRound className="size-16 text-muted-foreground" />
                    </div>
                  )}
                </div>
                <label className="block">
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void onFile(file);
                    }}
                  />
                  <Button variant="outline" className="w-full" asChild>
                    <span className="cursor-pointer">
                      <Camera /> {photo ? "Take another photo" : "Take a selfie"}
                    </span>
                  </Button>
                </label>
                <Button
                  variant="signal"
                  className="w-full"
                  disabled={!photo || busy}
                  onClick={() => void onSend()}
                >
                  {busy ? <GoGuardLoader /> : <CheckCircle2 />} Send to the parent
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Face the light and keep your face clear. This photo is only used for this pass.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

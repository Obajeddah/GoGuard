import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useMe, accessOf } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/auth-frame";
import { friendlyError } from "@/lib/form-errors";
import { changeEditCode, getEditCode } from "@/lib/security.functions";

export function SchoolSecurity() {
  const { data: me } = useMe();
  const access = accessOf(me);
  const client = useQueryClient();
  const [currentPin, setCurrentPin] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const read = useServerFn(getEditCode);
  const write = useServerFn(changeEditCode);
  const code = useQuery({
    queryKey: ["edit-code", me?.org?.id],
    enabled: access.isAdmin && access.isHq,
    queryFn: () => read(),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!/^\d{4}$/.test(pin) || pin !== confirm)
        throw new Error("Enter matching 4-digit codes");
      return write({ data: { current: currentPin, pin } });
    },
    onSuccess: () => {
      setCurrentPin("");
      setPin("");
      setConfirm("");
      client.invalidateQueries({ queryKey: ["edit-code"] });
      toast.success("Edit code changed. Keep the new one somewhere safe.");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <section className="space-y-4 rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="text-xl font-bold">Account security</h2>
      <p className="text-sm text-muted-foreground">
        Two-step sign-in is required for every administrator.
      </p>
      {access.isHq && (
        <>
          <h3 className="font-semibold">Student edit code</h3>
          {code.data?.pin ? (
            <div className="rounded-xl bg-signal/15 p-3 text-sm">
              <p>
                Your school's setup code is{" "}
                <span className="font-mono text-base font-semibold">{code.data.pin}</span>
              </p>
              <p className="mt-1 text-muted-foreground">
                Save it somewhere safe now. Once you change it, it is never shown here again.
              </p>
            </div>
          ) : code.data ? (
            <p className="text-sm text-muted-foreground">
              Your edit code is set and hidden. Enter the old code below to change it.
            </p>
          ) : null}
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <Field label="Old 4-digit code">
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="New 4-digit code">
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="Confirm new code">
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Button
              type="submit"
              disabled={
                save.isPending || currentPin.length !== 4 || pin.length !== 4 || pin !== confirm
              }
            >
              Change edit code
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

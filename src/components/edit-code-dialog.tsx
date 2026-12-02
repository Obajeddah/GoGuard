import { GoGuardLoader } from "@/components/goguard-loader";
import { useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { Field } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Asks for the 4-digit edit code the administrator set in Settings. Every
 * action that changes or reveals a student's record goes through this code, so
 * a browser left open on the office computer cannot be used on its own.
 *
 * `onSubmit` does the work and is given the code, so the same round trip both
 * checks the code and performs the change. A wrong code throws, and the message
 * is shown without closing the dialog.
 */
export function EditCodeDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Continue",
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string | undefined;
  onSubmit: (pin: string) => Promise<void>;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await onSubmit(pin);
      setPin("");
      onOpenChange(false);
    } catch (e) {
      setPin("");
      toast.error(e instanceof Error ? e.message : "That code didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) setPin("");
        onOpenChange(value);
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="size-4" /> {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="4-digit edit code" hint="The code set in Settings, under Security.">
            <Input
              required
              autoFocus
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </Field>
          <Button type="submit" variant="signal" className="w-full" disabled={busy || pin.length !== 4}>
            {busy && <GoGuardLoader />}
            {confirmLabel}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

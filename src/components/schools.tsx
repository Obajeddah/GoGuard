import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { accessOf, useMe } from "@/hooks/use-me";
import { setSelectedBranch, useBranch } from "@/hooks/use-branch";
import {
  billingState,
  EXTRA_CAMPUS_NAIRA,
  EXTRA_SCHOOL_BUSES,
  formatNaira,
  PLANS,
} from "@/lib/billing";
import { friendlyError } from "@/lib/form-errors";
import { createBranch } from "@/lib/staff.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/auth-frame";

/**
 * The schools (branches) of one organisation. Head office adds a branch here;
 * Pro covers a second one, and every branch after that is billed as an extra.
 * The form is only offered when the plan actually allows it, but the section
 * itself is always on screen so nobody has to hunt for it.
 */
export function Schools() {
  const { data: me } = useMe();
  const { branches } = useBranch();
  const access = accessOf(me);
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const plan = me?.org ? PLANS[billingState(me.org).effectivePlan] : null;

  // Buses per branch, so each one shows how many of its own it is using.
  const busesPerBranch = useQuery({
    queryKey: ["schools", "buses", me?.org?.id],
    enabled: !!me?.org,
    queryFn: async (): Promise<Record<string, number>> => {
      const { data, error } = await supabase
        .from("buses")
        .select("branch_id")
        .eq("org_id", me!.org!.id);
      if (error) throw error;
      return (data ?? []).reduce<Record<string, number>>((counts, row) => {
        const key = row.branch_id ?? "";
        counts[key] = (counts[key] ?? 0) + 1;
        return counts;
      }, {});
    },
  });

  const addBranch = useServerFn(createBranch);
  const add = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Enter the branch name");
      return addBranch({ data: { name: name.trim(), address: address.trim() } });
    },
    onSuccess: (data) => {
      setName("");
      setAddress("");
      client.invalidateQueries({ queryKey: ["me"] });
      client.invalidateQueries({ queryKey: ["schools"] });
      if (data) setSelectedBranch(data.id);
      toast.success(`${data?.name ?? "Branch"} added. Now give it an administrator from Team.`);
    },
    onError: (e) => toast.error(friendlyError(e)),
  });

  if (!access.isAdmin) return null;

  return (
    <section className="space-y-4 rounded-3xl border bg-card p-5 sm:p-6">
      <div>
        <h2 className="text-xl font-bold">Schools and branches</h2>
        <p className="text-sm text-muted-foreground">
          Every branch (school or campus) on this account. Gate staff, pupils and buses are kept
          inside the branch you pick here.
        </p>
        <ol className="mt-3 space-y-1 text-sm text-muted-foreground">
          <li>1. Add the branch here.</li>
          <li>
            2. Pick that branch in the header, then give it an administrator in Team, so they see
            only that branch.
          </li>
          <li>3. Add its buses in Fleet, each assigned to that branch.</li>
        </ol>
      </div>

      {!access.isHq ? (
        <p className="rounded-xl bg-secondary p-3 text-sm text-muted-foreground">
          You are signed in to one branch. A headquarters administrator adds the other branches.
        </p>
      ) : access.multiBranch ? (
        <form
          className="grid gap-3 rounded-2xl border bg-background p-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <p className="text-sm font-semibold sm:col-span-2">Add a branch</p>
          <Field label="Branch name">
            <Input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Montland Junior"
            />
          </Field>
          <Field label="Address">
            <Input
              maxLength={200}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, area, city"
            />
          </Field>
          <Button
            type="submit"
            variant="signal"
            disabled={add.isPending || !name.trim()}
            className="sm:col-span-2 sm:w-fit"
          >
            {add.isPending ? <Plus className="animate-pulse" /> : <Plus />} Add branch
          </Button>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {PLANS.pro.label} covers your first two branches. Each one after that is{" "}
            {formatNaira(EXTRA_CAMPUS_NAIRA)} a month for up to 100 pupils, with{" "}
            {EXTRA_SCHOOL_BUSES} buses included.
          </p>
        </form>
      ) : (
        <div className="rounded-xl bg-signal/15 p-3 text-sm">
          <p className="font-medium">Adding another branch is part of {PLANS.pro.label}.</p>
          <p className="mt-0.5 text-muted-foreground">
            {PLANS.standard.label} covers one branch. Move to {PLANS.pro.label} in Billing to open
            the next one under this same account.
          </p>
          <Button asChild size="sm" variant="outline" className="mt-2">
            <Link to="/settings" hash="billing">
              Go to Billing
            </Link>
          </Button>
        </div>
      )}

      <ul className="max-h-80 divide-y overflow-y-auto border-t pr-1">
        {branches.map((b) => {
          const allowance: number = b.is_main ? (plan?.mainBuses ?? 0) : (plan?.campusBuses ?? 0);
          return (
            <li key={b.id} className="flex items-start gap-3 py-3">
              <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-medium">{b.name}</p>
                {b.address && <p className="text-sm text-muted-foreground">{b.address}</p>}
                {plan?.transport && (
                  <p className="text-sm text-muted-foreground">
                    {busesPerBranch.data?.[b.id] ?? 0} of {allowance}{" "}
                    {allowance === 1 ? "bus" : "buses"}
                    {b.is_main ? " (main branch)" : ""}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

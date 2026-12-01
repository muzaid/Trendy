"use client";

import { FLAG_STATES, type FlagState } from "@vybe/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface FlagRow {
  key: string; label: string; description: string; default: FlagState;
  override: { state: FlagState; percentage: number; countries: string[] | null; reason: string; updatedAt: string } | null;
}

const STATE_LABEL: Record<FlagState, string> = { off: "Off", staff: "Staff only", on: "On for everyone", percentage: "Percentage rollout" };

export function FlagEditor({ flags, canEdit }: { flags: FlagRow[]; canEdit: boolean }) {
  return <div className="mt-6 space-y-4">{flags.map((f) => <Row key={f.key} f={f} canEdit={canEdit} />)}</div>;
}

function Row({ f, canEdit }: { f: FlagRow; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const current = f.override ?? { state: f.default, percentage: 0, countries: null, reason: "", updatedAt: "" };
  const [state, setState] = useState<FlagState>(current.state);
  const [percentage, setPercentage] = useState(String(current.percentage));
  const [countries, setCountries] = useState((current.countries ?? []).join(", "));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const list = countries.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
      await api(`/admin/flags/${f.key}`, { method: "PUT", body: { state, percentage: Number(percentage) || 0, countries: list.length ? list : null, reason } });
      toast("success", `${f.label} updated`);
      setReason("");
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <form onSubmit={save} className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto]">
        <div>
          <p className="font-display text-lg font-semibold text-ink-950">{f.label} <span className="font-mono text-xs font-normal text-ink-500">{f.key}</span></p>
          <p className="text-sm text-ink-600">{f.description}</p>
          <p className="mt-1 text-xs text-ink-500">
            Now: <strong>{STATE_LABEL[current.state]}</strong>{current.state === "percentage" && ` (${current.percentage}%)`}
            {current.countries?.length ? ` · only ${current.countries.join(", ")}` : ""}
            {f.override ? ` · reason: “${f.override.reason}”` : " · code default"}
          </p>
        </div>
        {canEdit && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:w-[460px]">
            <Field tone="light" label="State">{(p) => <Select {...p} tone="light" value={state} onChange={(e) => setState(e.target.value as FlagState)}>{FLAG_STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}</Select>}</Field>
            {state === "percentage"
              ? <Field tone="light" label="Percentage">{(p) => <Input {...p} tone="light" type="number" min={0} max={100} value={percentage} onChange={(e) => setPercentage(e.target.value)} />}</Field>
              : <Field tone="light" label="Countries" optional hint="e.g. AE, GB — blank = all">{(p) => <Input {...p} tone="light" value={countries} onChange={(e) => setCountries(e.target.value)} />}</Field>}
            <Field tone="light" label="Reason" className="sm:col-span-2">{(p) => <Input {...p} tone="light" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why are you changing this?" />}</Field>
            <Button type="submit" className="sm:col-span-2" loading={busy} disabled={reason.trim().length < 5}>Save</Button>
          </div>
        )}
      </form>
    </Panel>
  );
}

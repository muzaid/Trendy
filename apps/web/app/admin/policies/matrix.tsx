"use client";

import clsx from "clsx";
import { History } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

interface Cell { enabled: boolean; minAge: number | null; version: number; notes: string | null; effectiveAt: string; versions: number }
export interface PolicyData {
  canEdit: boolean;
  features: { key: string; label: string; ageRule: boolean; help: string }[];
  countries: { code: string; name: string; policies: Record<string, Cell | null> }[];
}

export function PolicyMatrix({ data }: { data: PolicyData }) {
  const [edit, setEdit] = useState<{ country: { code: string; name: string }; feature: PolicyData["features"][number]; cell: Cell | null } | null>(null);
  return (
    <Panel className="mt-6 !p-0 overflow-x-auto">
      <table className="w-full min-w-[900px] text-left text-sm">
        <thead className="bg-ink-50 text-xs tracking-wide text-ink-500 uppercase">
          <tr><th className="px-4 py-3 font-semibold">Country</th>{data.features.map((f) => <th key={f.key} className="px-3 py-3 font-semibold" title={f.help}>{f.label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {data.countries.map((c) => (
            <tr key={c.code}>
              <th scope="row" className="px-4 py-3 font-semibold text-ink-900">{c.name}</th>
              {data.features.map((f) => {
                const cell = c.policies[f.key] ?? null;
                return (
                  <td key={f.key} className="px-3 py-2">
                    <button onClick={() => setEdit({ country: c, feature: f, cell })} aria-label={`${c.name} — ${f.label}: ${cell ? (cell.enabled ? "on" : "off") : "not set"}`}
                      className={clsx("flex w-full flex-col items-start rounded-xl px-2.5 py-1.5 text-left ring-1 hover:ring-ink-300",
                        !cell ? "bg-ink-50 text-ink-400 ring-ink-100" : cell.enabled ? "bg-success-50 text-success-500 ring-success-500/20" : "bg-danger-50 text-danger-500 ring-danger-500/20")}>
                      <span className="font-semibold">{!cell ? "Not set" : cell.enabled ? "On" : "Off"}{cell?.minAge != null && ` · ${cell.minAge}+`}</span>
                      {cell && <span className="text-[11px] text-ink-500">v{cell.version}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {edit && <EditDialog key={`${edit.country.code}:${edit.feature.key}`} {...edit} canEdit={data.canEdit} onClose={() => setEdit(null)} />}
    </Panel>
  );
}

function EditDialog({ country, feature, cell, canEdit, onClose }: { country: { code: string; name: string }; feature: PolicyData["features"][number]; cell: Cell | null; canEdit: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(cell?.enabled ?? false);
  const [minAge, setMinAge] = useState(cell?.minAge != null ? String(cell.minAge) : "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ version: number; enabled: boolean; minAge: number | null; notes: string | null; effectiveAt: string }[] | null>(null);
  async function save() {
    setBusy(true);
    try {
      await api("/admin/policies", { method: "POST", body: { countryCode: country.code, featureKey: feature.key, enabled, minAge: feature.ageRule && minAge ? Number(minAge) : null, notes } });
      toast("success", "Policy updated (new version)"); onClose(); router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Couldn't save"); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={`${feature.label} · ${country.name}`} tone="light">
      <div className="space-y-4 p-5 text-sm">
        <p className="text-ink-600">{feature.help}</p>
        {cell && <p className="text-xs text-ink-500">Current: v{cell.version} since <LocalTime iso={cell.effectiveAt} /> — {cell.notes}</p>}
        {canEdit ? (
          <>
            <Checkbox tone="light" label="Enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            {feature.ageRule && <label className="block">Minimum age<Input tone="light" type="number" min={13} max={21} value={minAge} onChange={(e) => setMinAge(e.target.value)} className="mt-1 w-28" /></label>}
            <Textarea tone="light" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason / legal reference (required)" aria-label="Reason" />
            <Button loading={busy} disabled={notes.trim().length < 5} onClick={save}>Save new version</Button>
          </>
        ) : <p className="text-ink-500">Read-only: only platform admins can change policy.</p>}
        <div>
          <Button size="sm" variant="ghost" className="text-ink-600" icon={<History className="size-4" aria-hidden />} onClick={async () => setHistory((await api<{ data: NonNullable<typeof history> }>(`/admin/policies/history?country=${country.code}&feature=${feature.key}`)).data)}>Version history</Button>
          {history && (
            <ol className="mt-2 space-y-1 text-xs text-ink-600">
              {history.map((h) => <li key={h.version}>v{h.version}: {h.enabled ? "on" : "off"}{h.minAge != null && ` (${h.minAge}+)`} · <LocalTime iso={h.effectiveAt} style="date" /> · {h.notes}</li>)}
            </ol>
          )}
        </div>
      </div>
    </Dialog>
  );
}

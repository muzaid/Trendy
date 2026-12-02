"use client";

import { CRM_STAGE_LABELS, CRM_STAGES } from "@vybe/domain";
import clsx from "clsx";
import { CheckCircle2, Download, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ContactDetail } from "./page";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function ContactTools({ businessId, detail: d, team }: { businessId: string; detail: ContactDetail; team: { id: string; name: string; isYou: boolean }[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const base = `/businesses/${businessId}/customers/${d.contact.id}`;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [labels, setLabels] = useState(d.contact.labels.join(", "));
  const me = team.find((t) => t.isYou)?.id ?? team[0]?.id ?? "";
  const tomorrow = new Date(Date.now() + 86_400_000);
  const [fu, setFu] = useState({ note: "", assignedTo: me, due: new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) });

  async function call(key: string, method: "POST" | "PATCH" | "DELETE", path: string, body: object | undefined, ok: string, after?: () => void) {
    setBusy(key);
    try { await api(path, { method, body }); toast("success", ok); after?.(); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  }

  async function exportData() {
    try {
      const data = await api(`${base}/export`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `customer-${d.contact.id}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't export"); }
  }

  return (
    <>
      <Panel title={tr("Stage & labels")}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-1" role="group" aria-label={tr("Stage")}>
            {CRM_STAGES.map((s) => (
              <button key={s} type="button" aria-pressed={d.contact.stage === s} onClick={() => call(`stage-${s}`, "PATCH", base, { stage: s }, `Marked as ${CRM_STAGE_LABELS[s].toLowerCase()}`)}
                className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1", d.contact.stage === s ? "bg-ink-950 text-white ring-ink-950" : "text-ink-700 ring-ink-200 hover:bg-ink-50")}><Tr>{String(CRM_STAGE_LABELS[s] ?? "")}</Tr></button>
            ))}
          </div>
          <Field tone="light" label={tr("Labels")} hint={tr("Comma-separated")} className="min-w-56 flex-1">{(p) => <Input {...p} tone="light" value={labels} onChange={(e) => setLabels(e.target.value)} />}</Field>
          <Button variant="outline-light" loading={busy === "labels"} onClick={() => call("labels", "PATCH", base, { labels: labels.split(",").map((x) => x.trim()).filter(Boolean) }, "Labels saved")}><Tr>{"Save labels"}</Tr></Button>
        </div>
      </Panel>

      <Panel title={tr("Follow-ups")}>
        {d.followUps.length > 0 && (
          <ul className="mb-4 space-y-2 text-sm">
            {d.followUps.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3">
                <span className={clsx("flex-1", f.status !== "open" && "text-ink-500 line-through")}>{f.note}</span>
                <span className={clsx("text-xs", f.status === "open" && new Date(f.dueAt) < new Date() ? "font-semibold text-danger-500" : "text-ink-600")}><LocalTime iso={f.dueAt} /> · {f.assignee}</span>
                {f.status === "open" && <Button size="sm" variant="outline-light" icon={<CheckCircle2 className="size-4" aria-hidden />} loading={busy === f.id}
                  onClick={() => call(f.id, "PATCH", `/businesses/${businessId}/follow-ups/${f.id}`, { status: "done" }, "Follow-up done")}><Tr>{"Done"}</Tr></Button>}
              </li>
            ))}
          </ul>
        )}
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px_200px_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void call("fu", "POST", `${base}/follow-ups`, { note: fu.note, assignedTo: fu.assignedTo, dueAt: new Date(fu.due).toISOString() }, "Follow-up added", () => setFu({ ...fu, note: "" })); }}>
          <Field tone="light" label={tr("Follow up on")}>{(p) => <Input {...p} tone="light" value={fu.note} onChange={(e) => setFu({ ...fu, note: e.target.value })} placeholder={tr("Send the new menu")} />}</Field>
          <Field tone="light" label={tr("Who")}>{(p) => <Select {...p} tone="light" value={fu.assignedTo} onChange={(e) => setFu({ ...fu, assignedTo: e.target.value })}>{team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isYou ? " (you)" : ""}</option>)}</Select>}</Field>
          <Field tone="light" label={tr("When")}>{(p) => <Input {...p} tone="light" type="datetime-local" value={fu.due} onChange={(e) => setFu({ ...fu, due: e.target.value })} />}</Field>
          <Button type="submit" loading={busy === "fu"} disabled={fu.note.trim().length < 2}><Tr>{"Add"}</Tr></Button>
        </form>
      </Panel>

      <Panel title={tr("Notes")} action={<span className="text-xs text-ink-600"><Tr>{"Visible to your team only"}</Tr></span>}>
        <form onSubmit={(e) => { e.preventDefault(); void call("note", "POST", `${base}/notes`, { body: note }, "Note added", () => setNote("")); }} className="space-y-2">
          <Textarea tone="light" rows={2} aria-label={tr("New note")} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("What should the team know? Don't record sensitive details like health or payment information.")} />
          <Button size="sm" type="submit" loading={busy === "note"} disabled={!note.trim()}><Tr>{"Add note"}</Tr></Button>
        </form>
        <ul className="mt-4 space-y-3">
          {d.notes.map((n) => (
            <li key={n.id} className="rounded-2xl bg-ink-50 p-3 text-sm">
              <p className="whitespace-pre-line text-ink-900">{n.body}</p>
              <p className="mt-1 flex items-center justify-between text-xs text-ink-600">
                <span>{n.author} · <LocalTime iso={n.createdAt} style="relative" /></span>
                <button type="button" aria-label={tr("Delete note")} onClick={() => call(n.id, "DELETE", `${base}/notes/${n.id}`, undefined, "Note deleted")} className="rounded-full p-1 hover:bg-ink-100 hover:text-ink-900"><Trash2 className="size-3.5" aria-hidden /></button>
              </p>
            </li>
          ))}
        </ul>
      </Panel>

      {d.canManageData && (
        <Panel title={tr("Data requests")}>
          <p className="text-sm text-ink-700"><Tr>{"If this person asks for their data, export it. If they ask you to delete it, erase this record: notes, follow-ups, labels and any details you entered are removed. Their messages and bookings stay with those records."}</Tr></p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline-light" icon={<Download className="size-4" aria-hidden />} onClick={exportData}><Tr>{"Export"}</Tr></Button>
            <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} loading={busy === "erase"}
              onClick={() => { if (window.confirm("Erase this customer record? This can't be undone.")) void call("erase", "DELETE", base, undefined, "Record erased", () => router.push(`/studio/${businessId}/customers`)); }}><Tr>{"Erase record"}</Tr></Button>
          </div>
        </Panel>
      )}
    </>
  );
}

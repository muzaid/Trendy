"use client";

import { ACTION_LABEL, type ModerationAction } from "@vybe/domain";
import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface AppealItem {
  id: string; statement: string; status: string; createdAt: string; note: string | null; appellant: { displayName: string; handle: string };
  enforcement: { id: string; targetType: string; action: ModerationAction; policy: string; note: string; decidedAt: string; automatic: boolean; decidedByName: string | null };
  target: { title: string; body?: string };
}

export function AppealQueue({ items }: { items: AppealItem[] }) {
  if (!items.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="Nothing here" />;
  return <div className="mt-6 space-y-4">{items.map((a) => <Row key={a.id} a={a} />)}</div>;
}

function Row({ a }: { a: AppealItem }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(outcome: "upheld" | "overturned") {
    setBusy(outcome);
    try { await api(`/admin/appeals/${a.id}/decide`, { method: "POST", body: { outcome, note } }); toast("success", outcome === "overturned" ? "Overturned — action reversed" : "Decision upheld"); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't record"); }
    finally { setBusy(null); }
  }
  return (
    <Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="warning">{ACTION_LABEL[a.enforcement.action] ?? a.enforcement.action}</Badge>
            <Badge>{a.enforcement.targetType.replace("_", " ")}</Badge>
            <span className="text-xs text-ink-500">Appealed <LocalTime iso={a.createdAt} style="relative" /> by {a.appellant.displayName} (@{a.appellant.handle})</span>
          </div>
          <p className="mt-3 text-sm text-ink-500">Original decision by {a.enforcement.decidedByName ?? "a moderator"} · <LocalTime iso={a.enforcement.decidedAt} style="date" /></p>
          <p className="text-sm text-ink-800"><strong>{a.enforcement.policy}:</strong> {a.enforcement.note}</p>
          <p className="mt-3 text-sm font-semibold text-ink-900">Content</p>
          <p className="text-sm text-ink-700">{a.target.title}{a.target.body && <> — &ldquo;{a.target.body}&rdquo;</>}</p>
          <blockquote className="mt-3 rounded-xl bg-info-50 p-3 text-sm text-ink-800 ring-1 ring-info-500/20">&ldquo;{a.statement}&rdquo;</blockquote>
        </div>
        {a.status === "open" ? (
          <div className="space-y-2 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
            <Textarea tone="light" rows={3} aria-label="Reviewer note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your reasoning (sent to the person)" />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline-light" loading={busy === "upheld"} disabled={note.trim().length < 10} onClick={() => decide("upheld")}>Uphold</Button>
              <Button loading={busy === "overturned"} disabled={note.trim().length < 10} onClick={() => decide("overturned")}>Overturn</Button>
            </div>
            <p className="text-xs text-ink-500">You can&apos;t review an appeal of your own decision.</p>
          </div>
        ) : <p className="text-sm text-ink-600">{a.status} · {a.note}</p>}
      </div>
    </Panel>
  );
}

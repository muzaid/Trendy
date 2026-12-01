"use client";

import { ACTION_LABEL, type ModerationAction } from "@vybe/domain";
import { CheckCircle2, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface QueueItem {
  targetType: string; targetId: string; exists: boolean;
  target: { title: string; body?: string; imageUrl?: string | null; link?: string | null; state?: string };
  reasons: string[]; reports: number; automated: boolean; details: string[]; firstReportedAt: string; priority: number;
  actions: ModerationAction[]; subject: { userId: string | null; businessId: string | null; priorStrikes: number };
  decision: { status: string; decision: string | null; at: string } | null;
}

const REASON: Record<string, string> = {
  spam: "Spam", scam_or_fraud: "Scam or fraud", misleading_competition: "Misleading competition", counterfeit: "Counterfeit",
  hate_or_harassment: "Hate or harassment", violence: "Violence", adult_content: "Adult content", minor_safety: "Child safety",
  intellectual_property: "Intellectual property", other: "Other",
};
const POLICIES = ["Spam & self-promotion", "Scams & fraud", "Misleading competitions & prizes", "Counterfeit & restricted goods", "Hate & harassment", "Violence", "Adult content", "Child safety", "Intellectual property", "Community guidelines"];

export function ModerationQueue({ items, closed }: { items: QueueItem[]; closed: boolean }) {
  if (!items.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title={closed ? "Nothing decided recently" : "Queue is clear"}>{closed ? "" : "No open reports."}</EmptyState>;
  return <div className="mt-6 space-y-4">{items.map((i) => <Item key={`${i.targetType}:${i.targetId}`} i={i} closed={closed} />)}</div>;
}

function Item({ i, closed }: { i: QueueItem; closed: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [action, setAction] = useState<ModerationAction>(i.actions.includes("remove") ? "remove" : i.actions[0]!);
  const [policy, setPolicy] = useState(POLICIES[POLICIES.length - 1]!);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function decide() {
    setBusy(true);
    try {
      const r = await api<{ escalated: string[] }>("/admin/moderation/decide", { method: "POST", body: { targetType: i.targetType, targetId: i.targetId, action, policy, note } });
      toast("success", r.escalated.length ? `Decision recorded — repeat-offender policy also applied: ${r.escalated.join(", ").replace(/_/g, " ")}` : "Decision recorded");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Couldn't record the decision"); }
    finally { setBusy(false); }
  }
  const urgent = i.priority >= 70;
  return (
    <Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={urgent ? "danger" : "warning"}>Priority {i.priority}</Badge>
            <Badge>{i.targetType.replace("_", " ")}</Badge>
            {i.reasons.map((r) => <Badge key={r} tone={r === "minor_safety" ? "danger" : "neutral"}>{REASON[r] ?? r}</Badge>)}
            {i.automated && <Badge tone="info">Automated flag</Badge>}
            <span className="text-xs text-ink-500">{i.reports} report{i.reports === 1 ? "" : "s"} · first <LocalTime iso={i.firstReportedAt} style="relative" /></span>
          </div>
          <div className="mt-3 flex gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.target.imageUrl && <img src={i.target.imageUrl} alt="" className="size-20 shrink-0 rounded-xl object-cover ring-1 ring-ink-100" />}
            <div className="min-w-0">
              <p className="font-semibold text-ink-950">{i.target.title}</p>
              {i.target.body && <p className="mt-1 text-sm whitespace-pre-wrap text-ink-700">{i.target.body}</p>}
              <p className="mt-1 text-xs text-ink-500">State: {i.target.state ?? "—"} · owner has {i.subject.priorStrikes} active violation{i.subject.priorStrikes === 1 ? "" : "s"}</p>
              {i.target.link && <Link href={i.target.link} target="_blank" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-ink-700 underline">Open <ExternalLink className="size-3" aria-hidden /></Link>}
            </div>
          </div>
          {i.details.length > 0 && <ul className="mt-3 space-y-1 text-sm text-ink-600">{i.details.map((d, k) => <li key={k}>&ldquo;{d}&rdquo;</li>)}</ul>}
        </div>
        {closed ? (
          <p className="text-sm text-ink-600">{i.decision?.status === "dismissed" ? "Dismissed" : `Actioned: ${(i.decision?.decision ?? "").replace(/_/g, " ")}`} · <LocalTime iso={i.decision!.at} /></p>
        ) : (
          <div className="space-y-2 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
            <Select tone="light" aria-label="Decision" value={action} onChange={(e) => setAction(e.target.value as ModerationAction)}>
              {i.actions.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
            </Select>
            <Select tone="light" aria-label="Policy" value={policy} onChange={(e) => setPolicy(e.target.value)}>
              {POLICIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
            <Textarea tone="light" rows={3} aria-label="Explanation" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Explanation shown to the person affected" />
            <Button className="w-full" loading={busy} disabled={note.trim().length < 10 || !i.exists} onClick={decide}>Record decision</Button>
            <p className="text-xs text-ink-500">Removals and restrictions count as violations: 3 in 90 days restrict an account, 5 suspend it.</p>
          </div>
        )}
      </div>
    </Panel>
  );
}

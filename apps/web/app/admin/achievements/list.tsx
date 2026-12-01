"use client";

import { Award } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface AdminAchievement { id: string; code: string; label: string; subjectType: string; subject: string; state: "active" | "expired" | "revoked"; awardedAt: string; expiresAt: string | null; evidence: Record<string, unknown>; revokeReason: string | null }

export function AchievementList({ items }: { items: AdminAchievement[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(a: AdminAchievement, kind: "revoke" | "restore") {
    const text = prompt(kind === "revoke" ? "Reason for revoking (the holder sees this):" : "Note for restoring (audited):");
    if (!text) return;
    setBusy(a.id);
    try {
      await api(`/admin/achievements/${a.id}/${kind}`, { method: "POST", body: kind === "revoke" ? { reason: text } : { note: text } });
      toast("success", kind === "revoke" ? "Achievement revoked" : "Achievement restored");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }
  if (items.length === 0) return <EmptyState className="mt-8" icon={<Award className="size-6" aria-hidden />} title="Nothing here">No achievements match this filter.</EmptyState>;
  return (
    <ul className="mt-6 divide-y divide-ink-100 rounded-2xl bg-white ring-1 ring-ink-200">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink-950">{a.label} <span className="font-normal text-ink-500">· {a.subject} ({a.subjectType})</span></p>
            <p className="text-xs text-ink-500">Awarded <LocalTime iso={a.awardedAt} style="date" /> · evidence {Object.entries(a.evidence).map(([k, v]) => `${k}: ${String(v)}`).join(", ")}{a.revokeReason ? ` · revoked: ${a.revokeReason}` : ""}</p>
          </div>
          <Badge tone={a.state === "active" ? "success" : a.state === "revoked" ? "danger" : "neutral"}>{a.state}</Badge>
          {a.state === "revoked"
            ? <Button size="sm" variant="outline-light" loading={busy === a.id} onClick={() => void act(a, "restore")}>Restore</Button>
            : <Button size="sm" variant="ghost" className="text-danger-500" loading={busy === a.id} onClick={() => void act(a, "revoke")}>Revoke</Button>}
        </li>
      ))}
    </ul>
  );
}

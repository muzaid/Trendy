"use client";

import { getCountry } from "@vybe/domain";
import { BadgeCheck, CheckCircle2, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface Pending { id: string; name: string; slug: string; country: string; websiteUrl: string | null; contactEmail: string | null; createdAt: string; owner: string }

export function VerificationQueue({ items }: { items: Pending[] }) {
  if (!items.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="No pending requests" />;
  return <div className="mt-6 space-y-4">{items.map((b) => <Row key={b.id} b={b} />)}</div>;
}

function Row({ b }: { b: Pending }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(decision: "verified" | "rejected") {
    setBusy(decision);
    try { await api(`/admin/businesses/${b.id}/verification`, { method: "POST", body: { decision, note } }); toast("success", decision === "verified" ? `${b.name} verified` : "Request rejected"); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't record"); }
    finally { setBusy(null); }
  }
  return (
    <Panel>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="text-sm">
          <p className="font-display text-lg font-semibold text-ink-950">{b.name}</p>
          <p className="text-ink-600">{getCountry(b.country)?.name} · owner {b.owner} · joined <LocalTime iso={b.createdAt} style="date" /></p>
          <ul className="mt-2 space-y-1 text-ink-700">
            <li><Link href={`/b/${b.slug}`} target="_blank" className="inline-flex items-center gap-1 underline">Public profile <ExternalLink className="size-3" aria-hidden /></Link></li>
            {b.websiteUrl && <li>Website: <a href={b.websiteUrl} target="_blank" rel="noreferrer noopener" className="underline">{b.websiteUrl}</a></li>}
            {b.contactEmail && <li>Contact: {b.contactEmail}</li>}
          </ul>
        </div>
        <div className="space-y-2 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
          <Textarea tone="light" rows={3} aria-label="Note to the business" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the business (what was checked, or what's missing)" />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline-light" loading={busy === "rejected"} disabled={note.trim().length < 10} onClick={() => decide("rejected")}>Reject</Button>
            <Button icon={<BadgeCheck className="size-4" aria-hidden />} loading={busy === "verified"} disabled={note.trim().length < 10} onClick={() => decide("verified")}>Verify</Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

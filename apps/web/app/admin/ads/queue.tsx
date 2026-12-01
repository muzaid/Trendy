"use client";

import { AD_OBJECTIVE_LABEL, formatMoney, getCountry } from "@vybe/domain";
import { CheckCircle2, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface AdItem {
  id: string; name: string; objective: keyof typeof AD_OBJECTIVE_LABEL; currency: string; budgetMinor: number; spentMinor: number; startAt: string; endAt: string;
  countries: string[]; minAge: number; status: string; impressions: number; clicks: number;
  formatLabel?: string; ctaLabel?: string; productId?: string | null; competitionId?: string | null; interests?: string[];
  schedule?: { days: number[]; startHour: number; endHour: number; timeZone: string } | null; smart?: boolean;
  business: { id: string; name: string; slug: string; verificationStatus: "unverified" | "pending" | "verified" | "rejected" };
  video: { id: string; caption: string; posterUrl: string | null; moderationStatus: string };
}

export function AdReviewQueue({ items, reviewable }: { items: AdItem[]; reviewable: boolean }) {
  if (!items.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="Nothing here" />;
  return <div className="mt-6 space-y-4">{items.map((a) => <Row key={a.id} a={a} reviewable={reviewable} />)}</div>;
}

function Row({ a, reviewable }: { a: AdItem; reviewable: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function review(decision: "approve" | "reject") {
    setBusy(decision);
    try { await api(`/admin/ads/${a.id}/review`, { method: "POST", body: { decision, note } }); toast("success", decision === "approve" ? "Approved — it delivers from its start date" : "Rejected"); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Couldn't record"); }
    finally { setBusy(null); }
  }
  return (
    <Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex gap-4">
          <Link href={`/v/${a.video.id}`} target="_blank" aria-label={`Creative for ${a.name} (opens in a new tab)`} className="h-40 w-24 shrink-0 overflow-hidden rounded-xl bg-ink-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {a.video.posterUrl && <img src={a.video.posterUrl} alt="" className="size-full object-cover" />}
          </Link>
          <div className="min-w-0 text-sm">
            <p className="font-display text-lg font-semibold text-ink-950">{a.name}</p>
            <p className="flex items-center gap-1.5 text-ink-600">{a.business.name} <VerificationBadge status={a.business.verificationStatus} compact /></p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge>{AD_OBJECTIVE_LABEL[a.objective]}</Badge>
              <Badge>{formatMoney(a.budgetMinor, a.currency)} budget</Badge>
              <Badge>{a.minAge}+</Badge>
              <Badge>{a.countries.map((c) => getCountry(c)?.name ?? c).join(", ")}</Badge>
              {a.smart && <Badge>{a.formatLabel} · “{a.ctaLabel}”</Badge>}
              {(a.interests?.length ?? 0) > 0 && <Badge>Interests: {a.interests!.join(", ")}</Badge>}
              {a.schedule && <Badge>Schedule: {a.schedule.days.length} days/week, {a.schedule.startHour}:00–{a.schedule.endHour}:00 {a.schedule.timeZone}</Badge>}
            </div>
            {(a.productId || a.competitionId) && (
              <Link href={a.productId ? `/p/${a.productId}` : `/c/${a.competitionId}`} target="_blank" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline">Check where the button leads <ExternalLink className="size-3" aria-hidden /></Link>
            )}
            <p className="mt-2 text-ink-600"><LocalTime iso={a.startAt} style="date" /> → <LocalTime iso={a.endAt} style="date" /></p>
            <p className="mt-2 text-ink-700">&ldquo;{a.video.caption}&rdquo; <span className="text-xs text-ink-500">(video: {a.video.moderationStatus})</span></p>
            {!reviewable && <p className="mt-2 text-ink-600">{a.impressions.toLocaleString("en")} impressions · {a.clicks} clicks · {formatMoney(a.spentMinor, a.currency)} spent</p>}
            <Link href={`/v/${a.video.id}`} target="_blank" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline">Watch creative <ExternalLink className="size-3" aria-hidden /></Link>
          </div>
        </div>
        {reviewable && (
          <div className="space-y-2 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
            <Textarea tone="light" rows={3} aria-label="Note to advertiser" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the advertiser (required to reject)" />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline-light" loading={busy === "reject"} disabled={note.trim().length < 10} onClick={() => review("reject")}>Reject</Button>
              <Button loading={busy === "approve"} onClick={() => review("approve")}>Approve</Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

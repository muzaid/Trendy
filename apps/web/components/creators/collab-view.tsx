"use client";

import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { CheckCircle2, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { VideoDto } from "@/lib/types";
import type { CollabDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useFormatLocale } from "@/components/i18n/provider";

const D_STATUS: Record<string, string> = { pending: "Not submitted", submitted: "Waiting for review", changes_requested: "Changes requested", approved: "Approved" };

/** One collaboration, for either party. The API decides which actions are allowed; this renders them. */
export function CollabView({ c, myVideos = [], tone = "dark" }: { c: CollabDto; myVideos?: VideoDto[]; tone?: "dark" | "light" }) {
  const loc = useFormatLocale();
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const light = tone === "light";
  const can = (a: string) => c.actions.includes(a as never);

  async function call(key: string, path: string, body: object = {}, ok?: string) {
    setBusy(key);
    try { await api(`/collaborations/${c.id}${path}`, { method: "POST", body }); if (ok) toast("success", ok); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  }
  const box = light ? "rounded-3xl bg-white p-5 ring-1 ring-ink-100" : "rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10";
  const muted = light ? "text-ink-600" : "text-ink-300";
  const field = light ? "bg-white text-ink-900 ring-ink-200" : "bg-white/[0.04] text-white ring-white/10";

  return (
    <div className="space-y-5">
      <div className={box}>
        <p className={clsx("text-sm", muted)}><span className="font-mono">{c.reference}</span> · {c.statusLabel}</p>
        <h1 className={clsx("mt-1 font-display text-2xl font-bold", light ? "text-ink-950" : "text-white")}><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></h1>
        <p className={clsx("mt-1 text-sm", muted)}>{c.side === "creator" ? <><Tr>{"With"}</Tr>{" "}<Link href={`/b/${c.business.slug}`} className="underline"><bdi>{c.business.name}</bdi></Link></> : <><Tr>{"Creator"}</Tr>{" "}<Link href={`/creators/${c.creator.handle}`} className="underline">@{c.creator.handle}</Link></>}</p>
        <dl className={clsx("mt-4 grid gap-3 text-sm sm:grid-cols-3", light ? "text-ink-900" : "text-ink-100")}>
          <div><dt className={muted}><Tr>{"Fee"}</Tr></dt><dd className="font-semibold">{formatMoney(c.feeMinor, c.currency)}</dd></div>
          <div><dt className={muted}><Tr>{"Due"}</Tr></dt><dd>{new Date(c.dueAt).toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" })}</dd></div>
          <div><dt className={muted}><Tr>{"Usage rights"}</Tr></dt><dd>{c.usageRights}</dd></div>
        </dl>
        <p className={clsx("mt-4 whitespace-pre-line text-sm", light ? "text-ink-800" : "text-ink-200")}>{c.brief}</p>
        <p className={clsx("mt-4 rounded-2xl p-3 text-xs", light ? "bg-ink-50 text-ink-700" : "bg-white/[0.04] text-ink-300")}>{c.paymentNote} {c.disclosureRule}</p>
        {c.cancelReason && <p className={clsx("mt-2 text-sm", muted)}><Tr>{"Cancelled:"}</Tr>{" "}{c.cancelReason}</p>}
      </div>

      {can("accept") && (
        <div className={clsx(box, "flex flex-wrap items-center gap-3")}>
          <p className={clsx("flex-1 text-sm", muted)}><Tr>{"By accepting, you agree to the fee, deliverables, due date and usage rights above."}</Tr></p>
          <Button loading={busy === "accept"} onClick={() => call("accept", "/accept", {}, "Collaboration accepted")}><Tr>{"Accept"}</Tr></Button>
          <Button variant={light ? "outline-light" : "secondary"} loading={busy === "decline"} onClick={() => call("decline", "/decline", {}, "Declined")}><Tr>{"Decline"}</Tr></Button>
        </div>
      )}

      <div className={box}>
        <h2 className={clsx("font-semibold", light ? "text-ink-950" : "text-white")}><Tr>{"Deliverables"}</Tr></h2>
        <ol className="mt-3 space-y-4">
          {c.deliverables.map((d, i) => (
            <li key={d.id} className="text-sm">
              <p className={light ? "text-ink-900" : "text-white"}>{i + 1}. <bdi>{d.description}</bdi></p>
              <p className={clsx("text-xs", d.status === "approved" ? "text-success-500" : muted)}>{d.status === "approved" && <CheckCircle2 className="me-1 inline size-3.5" aria-hidden />}{D_STATUS[d.status]}{d.videoUrl && <> · <Link href={d.videoUrl} target="_blank" className="inline-flex items-center gap-0.5 underline"><Tr>{"view video"}</Tr><ExternalLink className="size-3" aria-hidden /></Link></>}</p>
              {d.feedback && <p className={clsx("mt-1 rounded-xl p-2 text-xs", light ? "bg-warning-500/10 text-ink-900" : "bg-gold-400/10 text-ink-100")}><Tr>{"Feedback:"}</Tr>{" "}{d.feedback}</p>}
              {can("submit") && (d.status === "pending" || d.status === "changes_requested") && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select aria-label={tr("Choose a video")} value={pick[d.id] ?? ""} onChange={(e) => setPick({ ...pick, [d.id]: e.target.value })} className={clsx("h-9 max-w-xs rounded-full px-3 text-sm ring-1", field)}>
                    <option value="">{tr("Choose one of your videos…")}</option>
                    {myVideos.map((v) => <option key={v.id} value={v.id}>{(v.caption || "Untitled").slice(0, 50)}{v.isSponsored ? " · Paid partnership" : ""}</option>)}
                  </select>
                  <Button size="sm" loading={busy === d.id} disabled={!pick[d.id]} onClick={() => call(d.id, `/deliverables/${d.id}/submit`, { videoId: pick[d.id] }, "Submitted for review")}><Tr>{"Submit"}</Tr></Button>
                </div>
              )}
              {can("review") && d.status === "submitted" && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button size="sm" loading={busy === `a-${d.id}`} onClick={() => call(`a-${d.id}`, `/deliverables/${d.id}/review`, { decision: "approve" }, "Approved")}><Tr>{"Approve"}</Tr></Button>
                  <input aria-label={tr("What needs to change")} placeholder={tr("What needs to change")} value={feedback[d.id] ?? ""} onChange={(e) => setFeedback({ ...feedback, [d.id]: e.target.value })} className={clsx("h-9 min-w-48 flex-1 rounded-full px-3 text-sm ring-1", field)} />
                  <Button size="sm" variant={light ? "outline-light" : "secondary"} loading={busy === `c-${d.id}`} disabled={(feedback[d.id] ?? "").trim().length < 5}
                    onClick={() => call(`c-${d.id}`, `/deliverables/${d.id}/review`, { decision: "changes", feedback: feedback[d.id] }, "Changes requested")}><Tr>{"Request changes"}</Tr></Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>

      {can("cancel") && (
        <div className={clsx(box, "space-y-2")}>
          <input aria-label={tr("Reason for cancelling")} placeholder={tr("Reason for cancelling (shared with the other side)")} value={reason} onChange={(e) => setReason(e.target.value)} className={clsx("h-10 w-full rounded-full px-4 text-sm ring-1", field)} />
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="danger" size="sm" loading={busy === "cancel"} disabled={reason.trim().length < 5} onClick={() => { if (window.confirm("Cancel this collaboration?")) void call("cancel", "/cancel", { reason }, "Cancelled"); }}><Tr>{"Cancel collaboration"}</Tr></Button>
            <Link href={`/support?new=campaign`} className={clsx("text-sm underline", muted)}><Tr>{"Disagreement? Open a dispute"}</Tr></Link>
          </div>
        </div>
      )}
    </div>
  );
}

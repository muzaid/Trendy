"use client";

import { DISPUTE_REASONS, formatMoney, getCountry, ordinal } from "@vybe/domain";
import clsx from "clsx";
import { AlertTriangle, BadgeCheck, CheckCircle2, Download, FlaskConical, Gift, Lock, PackageCheck, Trophy, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Timeline } from "@/components/fulfillment/timeline";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { labelTone, METHOD_LABEL, type CaseSummary, type ShippingAddress, type SponsorDashboard } from "@/lib/fulfillment-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { CountryList, CountryName } from "@/components/i18n/country";

const VIEWS = [
  { key: "action", label: "Needs action", test: (c: CaseSummary) => ["claimed", "preparing"].includes(c.status) },
  { key: "waiting", label: "Waiting for winner", test: (c: CaseSummary) => c.status === "claim_pending" },
  { key: "shipped", label: "In transit", test: (c: CaseSummary) => c.status === "shipped" || c.status === "delivered" },
  { key: "overdue", label: "Overdue", test: (c: CaseSummary) => c.overdue && ["claimed", "preparing", "shipped"].includes(c.status) },
  { key: "disputed", label: "Disputed", test: (c: CaseSummary) => c.status === "disputed" },
  { key: "done", label: "Completed", test: (c: CaseSummary) => ["closed", "expired", "cancelled"].includes(c.status) },
] as const;

const caseTitle = (c: CaseSummary) => c.prize ? `${c.prize.kind === "rank" ? `${ordinal(c.prize.rank ?? 0)} place` : c.prize.awardName} — ${c.prize.title}` : c.reward?.title ?? "Reward";

export function FulfillmentDashboard({ businessId, data, initialView }: { businessId: string; data: SponsorDashboard; initialView: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [view, setView] = useState(VIEWS.some((v) => v.key === initialView) ? initialView : "action");
  const [selected, setSelected] = useState<string[]>([]);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const counts = useMemo(() => Object.fromEntries(VIEWS.map((v) => [v.key, data.cases.filter(v.test).length])), [data.cases]);
  const rows = data.cases.filter(VIEWS.find((v) => v.key === view)!.test);
  const preparable = rows.filter((c) => c.status === "claimed" && c.method === "shipping");

  async function bulkPrepare() {
    setBulkBusy(true);
    try {
      const r = await api<{ results: { ok: boolean }[] }>(`/businesses/${businessId}/fulfillment/bulk-prepare`, { method: "POST", body: { caseIds: selected } });
      toast("success", `${r.results.filter((x) => x.ok).length} marked as preparing`);
      setSelected([]);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Bulk update failed"); } finally { setBulkBusy(false); }
  }

  const open = data.cases.filter((c) => !["closed", "expired", "cancelled"].includes(c.status)).length;
  return (
    <div className="space-y-6">
      {data.frozen && (
        <Alert kind="danger" title={tr("New competitions are paused for this business")}>
          {data.frozen.reason}{" "}<Tr>{"Deliver overdue prizes and resolve disputes, then contact VYBE support to lift the pause. Running competitions and deliveries continue normally."}</Tr></Alert>
      )}

      <section aria-label={tr("Fulfilment health")} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label={tr("Open prizes")} value={open} />
        <Kpi label={tr("Needs action")} value={counts.action ?? 0} tone={counts.action ? "warning" : undefined} />
        <Kpi label={tr("Overdue")} value={counts.overdue ?? 0} tone={counts.overdue ? "danger" : undefined} />
        <Kpi label={tr("Open disputes")} value={counts.disputed ?? 0} tone={counts.disputed ? "danger" : undefined} />
        <Kpi label={tr("On-time delivery")} value={data.reliability.show ? `${data.reliability.onTimeRate}%` : "—"} hint={tr(data.reliability.show ? `${data.metrics?.dueCases} prizes due (180 days)` : "Shown after 3 prizes are due")} />
      </section>

      <Panel title={tr("Prize obligations ledger")} action={<span className="flex items-center gap-1 text-xs text-ink-500"><Lock className="size-3.5" aria-hidden /><Tr>{"Reserved at launch · can't be over-issued"}</Tr></span>}>
        {data.ledger.length === 0 ? <p className="text-sm text-ink-500"><Tr>{"Obligations appear here when a competition is published."}</Tr></p> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] text-start text-sm">
              <thead className="text-xs tracking-wide text-ink-500 uppercase">
                <tr><th className="py-2 pe-4 font-semibold"><Tr>{"Obligation"}</Tr></th><th className="py-2 pe-4 font-semibold"><Tr>{"Competition"}</Tr></th><th className="py-2 pe-4 text-end font-semibold"><Tr>{"Reserved"}</Tr></th><th className="py-2 pe-4 text-end font-semibold"><Tr>{"Issued"}</Tr></th><th className="py-2 pe-4 text-end font-semibold"><Tr>{"Fulfilled"}</Tr></th><th className="py-2 pe-4 text-end font-semibold"><Tr>{"Expired"}</Tr></th><th className="py-2 text-end font-semibold"><Tr>{"Outstanding value"}</Tr></th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pe-4"><span className="flex items-center gap-2 font-medium text-ink-900">{l.rewardKind === "prize" ? <Trophy className="size-4 text-gold-500" aria-hidden /> : <Gift className="size-4 text-ink-400" aria-hidden />}<Tr>{String(l.label ?? "")}</Tr></span></td>
                    <td className="py-2.5 pe-4 text-ink-600">{l.competitionTitle}</td>
                    <td className="py-2.5 pe-4 text-end tabular-nums">{l.reservedQuantity.toLocaleString("en")}</td>
                    <td className="py-2.5 pe-4 text-end tabular-nums">{l.issuedQuantity.toLocaleString("en")}</td>
                    <td className="py-2.5 pe-4 text-end tabular-nums">{l.fulfilledQuantity.toLocaleString("en")}</td>
                    <td className="py-2.5 pe-4 text-end tabular-nums text-ink-500">{l.expiredQuantity.toLocaleString("en")}</td>
                    <td className={clsx("py-2.5 text-end font-semibold tabular-nums", l.outstanding > 0 ? "text-ink-950" : "text-ink-400")}>{formatMoney(l.outstanding * l.unitValueMinor, l.currency)}<span className="ms-1 font-normal text-ink-400">({l.outstanding})</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title={tr("Prizes to deliver")}
        action={<a href={`/api/v1/businesses/${businessId}/fulfillment/manifest`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-ink-900 ring-1 ring-ink-200 hover:bg-ink-50"><Download className="size-3.5" aria-hidden /><Tr>{"Shipping manifest (CSV)"}</Tr></a>}
      >
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={tr("Case filter")}>
          {VIEWS.map((v) => (
            <button key={v.key} role="tab" aria-selected={view === v.key} onClick={() => { setView(v.key); setSelected([]); }}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === v.key ? "bg-ink-950 text-white" : "bg-ink-50 text-ink-600 hover:bg-ink-100")}>
              <Tr>{String(v.label ?? "")}</Tr> <span className="ms-0.5 tabular-nums opacity-70">{counts[v.key]}</span>
            </button>
          ))}
        </div>
        {preparable.length > 0 && (
          <div className="mt-4 flex items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-ink-950" checked={selected.length === preparable.length} onChange={(e) => setSelected(e.target.checked ? preparable.map((c) => c.id) : [])} /><Tr>{"Select all claimed shipments"}</Tr></label>
            <Button size="sm" variant="outline-light" disabled={!selected.length} loading={bulkBusy} onClick={bulkPrepare}><Tr>{"Mark"}</Tr>{" "}{selected.length || ""}{" "}<Tr>{"as preparing"}</Tr></Button>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState className="mt-5" icon={<PackageCheck className="size-6" aria-hidden />} title={tr("Nothing here")}><Tr>{"No prizes in this state."}</Tr></EmptyState>
        ) : (
          <ul className="mt-4 divide-y divide-ink-100">
            {rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                {c.status === "claimed" && c.method === "shipping" && (
                  <input type="checkbox" aria-label={`Select ${caseTitle(c)}`} className="accent-ink-950" checked={selected.includes(c.id)} onChange={(e) => setSelected((s) => e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id))} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink-900">{caseTitle(c)}</p>
                  <p className="text-xs text-ink-500">{c.competition.title} · <Tr>{c.winner?.displayName ?? "Winner"}</Tr> · {METHOD_LABEL[c.method] ?? c.method}</p>
                </div>
                <div className="text-end text-xs text-ink-500">
                  {c.status === "claim_pending" ? <><Tr>{"Claim by"}</Tr>{" "}<LocalTime iso={c.claimDeadline} style="date" /></> : c.dueAt && !["closed", "delivered"].includes(c.status) ? <><Tr>{"Due"}</Tr>{" "}<LocalTime iso={c.dueAt} style="date" /></> : c.deliveredAt ? <><Tr>{"Delivered"}</Tr>{" "}<LocalTime iso={c.deliveredAt} style="date" /></> : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {c.overdue && ["claimed", "preparing", "shipped"].includes(c.status) && <Badge tone="danger" icon={<AlertTriangle className="size-3" aria-hidden />}><Tr>{"Overdue"}</Tr></Badge>}
                  <Badge tone={labelTone(c.label)}><Tr>{String(c.label ?? "")}</Tr></Badge>
                </div>
                <Button size="sm" variant="outline-light" onClick={() => setOpenCase(c.id)}><Tr>{"Open"}</Tr></Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {openCase && <CaseSheet caseId={openCase} devTools={data.devTools} onClose={() => setOpenCase(null)} onChanged={() => router.refresh()} />}
    </div>
  );
}

function Kpi({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: "warning" | "danger" }) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink-100">
      <p className="text-sm text-ink-500"><Tr>{label}</Tr></p>
      <p className={clsx("mt-1 font-display text-3xl font-bold tabular-nums", tone === "danger" ? "text-danger-500" : tone === "warning" ? "text-warning-500" : "text-ink-950")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-400"><Tr>{hint}</Tr></p>}
    </div>
  );
}

// ───────────── Case detail ─────────────

interface Detail { case: CaseSummary; claim: { shipping: ShippingAddress | null; deliveryEmail: string | null; note: string | null; codeIssued: boolean } | null; purged: boolean }

function CaseSheet({ caseId, devTools, onClose, onChanged }: { caseId: string; devTools: boolean; onClose: () => void; onChanged: () => void }) {
  const tr = useTr();
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Detail>(`/fulfillment/${caseId}`).then((x) => { if (live) setD(x); }).catch((e) => { if (live) setErr(e instanceof ApiError ? e.message : "Couldn't load the case"); });
    return () => { live = false; };
  }, [caseId]);
  const reload = async () => { setD(await api<Detail>(`/fulfillment/${caseId}`)); onChanged(); };

  async function act(key: string, path: string, body?: unknown, ok = "Updated") {
    setBusy(key);
    try {
      await api(`/fulfillment/${caseId}/${path}`, { method: "POST", body: body ?? {} });
      toast("success", ok);
      await reload();
      return true;
    } catch (e) {
      toast("error", e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Action failed");
      return false;
    } finally { setBusy(null); }
  }

  async function upload(file: File) {
    const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", { method: "POST", body: { kind: "image", mimeType: file.type, byteSize: file.size } });
    const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, "upload", (await res.json().catch(() => null))?.error?.message ?? "Upload failed");
    return s.asset.id;
  }

  const c = d?.case;
  return (
    <Dialog open onClose={onClose} title={tr(c ? caseTitle(c) : "Prize")} variant="sheet" tone="light">
      {!d ? (
        <div className="grid h-40 place-items-center">{err ? <p className="text-sm text-danger-500">{err}</p> : <Spinner />}</div>
      ) : (
        <div className="space-y-6 p-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={labelTone(c!.label)}>{c!.label}</Badge>
            {c!.overdue && <Badge tone="danger"><Tr>{"Overdue"}</Tr></Badge>}
            <span className="text-ink-500"><Tr>{String(METHOD_LABEL[c!.method] ?? "")}</Tr></span>
          </div>

          <section>
            <h3 className="font-semibold text-ink-900"><Tr>{"Winner"}</Tr></h3>
            <p className="mt-1 text-ink-700">{c!.winner?.displayName} <span className="text-ink-400">@{c!.winner?.handle}</span></p>
            {d.claim?.shipping && (
              <address className="mt-2 rounded-xl bg-ink-50 p-3 not-italic text-ink-700 ring-1 ring-ink-100">
                {d.claim.shipping.fullName}<br />{d.claim.shipping.line1}{d.claim.shipping.line2 && <>, {d.claim.shipping.line2}</>}<br />
                {d.claim.shipping.city}{d.claim.shipping.region && `, ${d.claim.shipping.region}`} {d.claim.shipping.postalCode}<br /><CountryName code={d.claim.shipping.country} />
                {d.claim.shipping.phone && <><br />{d.claim.shipping.phone}</>}
                <span className="mt-2 flex items-center gap-1 text-xs text-ink-400"><Lock className="size-3" aria-hidden /><Tr>{"Encrypted · this view is recorded in the activity log"}</Tr></span>
              </address>
            )}
            {d.claim?.deliveryEmail && <p className="mt-1 text-ink-600"><Tr>{"Send to:"}</Tr>{" "}{d.claim.deliveryEmail}</p>}
            {d.claim?.note && <p className="mt-1 text-ink-600"><Tr>{"Note:"}</Tr>{" "}{d.claim.note}</p>}
            {d.purged && <p className="mt-1 text-xs text-ink-400"><Tr>{"Claim details were deleted after the retention period."}</Tr></p>}
            {c!.status === "claim_pending" && <p className="mt-1 text-ink-500"><Tr>{"Waiting for the winner to claim (by"}</Tr>{" "}<LocalTime iso={c!.claimDeadline} /><Tr>{"). You'll be notified."}</Tr></p>}
          </section>

          {c!.dispute && (
            <Alert kind={c!.status === "disputed" ? "danger" : "info"} title={tr(c!.status === "disputed" ? "Winner reported a problem — VYBE is reviewing" : `Dispute resolved: ${c!.dispute.resolution?.replace(/_/g, " ")}`)}>
              {DISPUTE_REASONS[c!.dispute.reason as keyof typeof DISPUTE_REASONS]}: &ldquo;{c!.dispute.details}&rdquo;
              {c!.status === "disputed" && <span className="mt-1 block"><Tr>{"Add your evidence below. Only VYBE can close a dispute; marking it delivered again isn't possible."}</Tr></span>}
            </Alert>
          )}

          <Actions c={c!} busy={busy} act={act} upload={upload} devTools={devTools} caseId={caseId} reload={reload} />

          <section>
            <h3 className="mb-3 font-semibold text-ink-900"><Tr>{"History"}</Tr></h3>
            <Timeline events={c!.events} tone="light" />
          </section>
        </div>
      )}
    </Dialog>
  );
}

function Actions({ c, busy, act, upload, devTools, caseId, reload }: {
  c: CaseSummary; busy: string | null; devTools: boolean; caseId: string;
  act: (key: string, path: string, body?: unknown, ok?: string) => Promise<boolean>;
  upload: (f: File) => Promise<string>;
  reload: () => Promise<void>;
}) {
  const tr = useTr();
  const toast = useToast();
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [code, setCode] = useState("");
  const [instructions, setInstructions] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const canShip = c.method === "shipping" && ["claimed", "preparing"].includes(c.status);
  const canCode = (c.method === "digital_code" || c.method === "email_voucher") && ["claimed", "preparing"].includes(c.status);
  const canMark = ["claimed", "preparing", "shipped"].includes(c.status);

  async function withEvidence(path: "mark-delivered" | "respond", ok: string) {
    if (path === "mark-delivered" && !file) { toast("error", tr("Attach a photo or screenshot as proof")); return; }
    setUploading(true);
    try {
      const evidenceAssetId = file ? await upload(file) : undefined;
      if (await act(path, path, { note, evidenceAssetId }, ok)) { setNote(""); setFile(null); }
    } catch (e) { toast("error", e instanceof Error ? e.message : "Upload failed"); } finally { setUploading(false); }
  }

  const fileInput = (
    <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={tr("Evidence image")} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      className="block w-full text-sm text-ink-600 file:me-3 file:rounded-full file:border-0 file:bg-ink-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink-800" />
  );

  return (
    <div className="space-y-5">
      {c.status === "claimed" && c.method === "shipping" && (
        <Button size="sm" variant="outline-light" loading={busy === "prepare"} onClick={() => act("prepare", "prepare", undefined, "Marked as preparing")}><Tr>{"Mark as preparing"}</Tr></Button>
      )}
      {canShip && (
        <form className="space-y-3 rounded-2xl p-4 ring-1 ring-ink-100" onSubmit={(e: FormEvent) => { e.preventDefault(); void act("ship", "ship", { carrier, trackingNumber: tracking }, "Shipped — the winner has been notified"); }}>
          <h3 className="flex items-center gap-2 font-semibold text-ink-900"><Truck className="size-4" aria-hidden /><Tr>{"Ship with tracking"}</Tr></h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tr("Carrier")} tone="light">{(p) => (<Input {...p} tone="light" value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder={tr("DHL Express")} required />)}</Field>
            <Field label={tr("Tracking number")} tone="light">{(p) => (<Input {...p} tone="light" value={tracking} onChange={(e) => setTracking(e.target.value)} required />)}</Field>
          </div>
          <p className="text-xs text-ink-500"><Tr>{"Carrier scans confirm delivery automatically and count as verified."}</Tr></p>
          <Button type="submit" size="sm" loading={busy === "ship"}><Tr>{"Mark shipped"}</Tr></Button>
        </form>
      )}
      {canCode && (
        <form className="space-y-3 rounded-2xl p-4 ring-1 ring-ink-100" onSubmit={(e: FormEvent) => { e.preventDefault(); void act("code", "issue-code", { code, instructions: instructions || undefined }, "Code issued — only the winner can see it"); }}>
          <h3 className="font-semibold text-ink-900"><Tr>{"Issue code or voucher"}</Tr></h3>
          <Field label={tr("Code")} tone="light" hint={tr("Stored encrypted. Shown only to the winner.")}>{(p) => (<Input {...p} tone="light" value={code} onChange={(e) => setCode(e.target.value)} required minLength={4} autoComplete="off" />)}</Field>
          <Field label={tr("How to redeem")} tone="light" optional>{(p) => (<Input {...p} tone="light" value={instructions} onChange={(e) => setInstructions(e.target.value)} />)}</Field>
          <Button type="submit" size="sm" loading={busy === "code"}><Tr>{"Issue code"}</Tr></Button>
        </form>
      )}
      {canMark && (
        <div className="space-y-3 rounded-2xl p-4 ring-1 ring-ink-100">
          <h3 className="font-semibold text-ink-900"><Tr>{"Report delivered"}</Tr></h3>
          <p className="text-xs text-ink-500"><Tr>{"Your report is shown publicly as “sponsor-reported” until the carrier or the winner confirms it. Proof is required."}</Tr></p>
          <Field label={tr("What does the proof show?")} tone="light">{(p) => (<Input {...p} tone="light" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("Signed courier receipt")} />)}</Field>
          {fileInput}
          <Button size="sm" variant="outline-light" loading={uploading || busy === "mark-delivered"} onClick={() => withEvidence("mark-delivered", "Marked delivered")}><Tr>{"Mark delivered"}</Tr></Button>
        </div>
      )}
      {c.status === "disputed" && (
        <div className="space-y-3 rounded-2xl p-4 ring-1 ring-ink-100">
          <h3 className="font-semibold text-ink-900"><Tr>{"Respond to VYBE"}</Tr></h3>
          <Field label={tr("Your response")} tone="light">{(p) => (<Textarea {...p} tone="light" value={note} onChange={(e) => setNote(e.target.value)} rows={3} minLength={5} />)}</Field>
          {fileInput}
          <Button size="sm" loading={uploading || busy === "respond"} onClick={() => withEvidence("respond", "Response sent to VYBE")}><Tr>{"Send response"}</Tr></Button>
        </div>
      )}
      {devTools && c.status === "shipped" && (
        <div className="space-y-2 rounded-2xl border border-dashed border-warning-500/50 bg-warning-50 p-4">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-warning-500 uppercase"><FlaskConical className="size-4" aria-hidden /><Tr>{"Mock carrier — development only"}</Tr></p>
          <p className="text-xs text-ink-600"><Tr>{"No real carrier is connected. These buttons send a simulated carrier scan through the same webhook processing used in production."}</Tr></p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline-light" onClick={async () => { await api(`/dev/carrier/${caseId}/simulate`, { method: "POST", body: { status: "in_transit" } }).then(reload).catch(() => toast("error", tr("Simulation failed"))); }}><Tr>{"Simulate “in transit”"}</Tr></Button>
            <Button size="sm" variant="outline-light" icon={<BadgeCheck className="size-4" aria-hidden />} onClick={async () => { await api(`/dev/carrier/${caseId}/simulate`, { method: "POST", body: { status: "delivered" } }).then(reload).then(() => toast("success", tr("Carrier confirmed delivery (simulated)"))).catch(() => toast("error", tr("Simulation failed"))); }}><Tr>{"Simulate “delivered”"}</Tr></Button>
          </div>
        </div>
      )}
      {!canShip && !canCode && !canMark && c.status !== "disputed" && c.status !== "claimed" && (
        <p className="flex items-center gap-2 text-ink-500"><CheckCircle2 className="size-4" aria-hidden /><Tr>{"No action needed from you right now."}</Tr></p>
      )}
    </div>
  );
}

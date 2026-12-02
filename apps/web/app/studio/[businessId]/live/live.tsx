"use client";

import { LIVE_BROADCAST_LABEL, LIVE_BROADCAST_TYPES, LIVE_LIMITS, type LiveBroadcastType } from "@vybe/domain";
import { Copy, ExternalLink, FlaskConical, Gauge, Radio } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface StudioEvent { id: string; title: string; status: string; scheduledAt: string; startedAt: string | null; endedAt: string | null; ageRestricted: boolean; peakViewers: number; stopReason: string | null; broadcastType?: string; replayEnabled?: boolean }

const TONE: Record<string, "success" | "info" | "neutral" | "danger"> = { live: "success", scheduled: "info", ended: "neutral", cancelled: "neutral", stopped: "danger" };

export function StudioLive({ businessId, data, products, competitions, shopping }: {
  businessId: string; data: { data: StudioEvent[]; available: boolean; provider: { name: string; mock: boolean } };
  products: { id: string; title: string }[]; competitions: { id: string; title: string }[]; shopping: boolean;
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const empty = { title: "", description: "", at: "", ageRestricted: false, productIds: [] as string[], competitionId: "", broadcastType: "general" as LiveBroadcastType, paidPartnership: false, partnerName: "", giftedProducts: false, affiliateLinks: false, replayEnabled: true };
  const [f, setF] = useState(empty);
  const maxProducts = shopping ? LIVE_LIMITS.maxProducts : 6;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [ingest, setIngest] = useState<{ url: string; key: string; mock: boolean } | null>(null);

  async function schedule() {
    setBusy("create"); setErrors({});
    try {
      await api(`/businesses/${businessId}/live`, { method: "POST", body: {
        title: f.title, description: f.description, scheduledAt: new Date(f.at).toISOString(), ageRestricted: f.ageRestricted, productIds: f.productIds, competitionId: f.competitionId || null,
        ...(shopping ? { broadcastType: f.broadcastType, replayEnabled: f.replayEnabled, disclosures: { paidPartnership: f.paidPartnership, partnerName: f.paidPartnership ? f.partnerName.trim() || null : null, giftedProducts: f.giftedProducts, affiliateLinks: f.affiliateLinks } } : {}),
      } });
      toast("success", tr("Live event scheduled"));
      setF(empty);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) { const fe = e.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast("error", e.message); }
    } finally { setBusy(null); }
  }
  async function act(id: string, path: string, ok: string) {
    setBusy(`${id}:${path}`);
    try {
      const r = await api<{ ingest?: { url: string; key: string; mock: boolean } }>(`/live/${id}/${path}`, { method: "POST" });
      if (r.ingest) setIngest(r.ingest);
      toast("success", ok);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      {data.provider.mock && (
        <Alert kind="warning" title={tr("Mock live provider (development)")}><Tr>{"No video provider is connected, so no real stream is ingested. Going live plays one of your published videos on a loop and the room is labelled “Simulated stream”. Chat, moderation and safety tools work for real."}</Tr></Alert>
      )}
      {ingest && (
        <Panel title={tr("Streaming software settings")}>
          <p className="text-sm text-ink-600"><Tr>{"Paste these into OBS or your encoder. The stream key is shown only once."}</Tr><Tr>{ingest.mock && " (Mock values — nothing will receive this stream.)"}</Tr></p>
          <dl className="mt-3 space-y-2 text-sm">
            {[["Server", ingest.url], ["Stream key", ingest.key]].map(([k, v]) => (
              <div key={k} className="flex items-center gap-2"><dt className="w-24 text-ink-500"><Tr>{k}</Tr></dt><dd className="min-w-0 flex-1 truncate font-mono">{v}</dd>
                <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" aria-hidden />} aria-label={`Copy ${k}`} onClick={async () => { if (await copyText(v!)) toast("success", tr("Copied")); else toast("error", tr("Couldn't copy")); }} /></div>
            ))}
          </dl>
        </Panel>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[400px_1fr]">
        <Panel title={tr("Schedule an event")}>
          {!data.available ? <Alert kind="warning" title={tr("Live isn't available in your country yet")} /> : (
            <div className="space-y-4">
              {shopping && (
                <Field tone="light" label={tr("Type of live")} error={errors.broadcastType}>{(p) => (
                  <Select {...p} tone="light" value={f.broadcastType} onChange={(e) => setF({ ...f, broadcastType: e.target.value as LiveBroadcastType })}>
                    {LIVE_BROADCAST_TYPES.map((t) => <option key={t} value={t}><Tr>{String(LIVE_BROADCAST_LABEL[t] ?? "")}</Tr></option>)}
                  </Select>
                )}</Field>
              )}
              <Field tone="light" label={tr("Title")} error={errors.title}>{(p) => <Input {...p} tone="light" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={100} />}</Field>
              <Field tone="light" label={tr("Description")} optional>{(p) => <Textarea {...p} tone="light" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={1000} />}</Field>
              <Field tone="light" label={tr("Starts")} error={errors.scheduledAt}>{(p) => <Input {...p} tone="light" type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} />}</Field>
              {products.length > 0 && (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Products to feature"}</Tr>{" "}<span className="font-normal text-ink-500"><Tr>{"(up to"}</Tr>{" "}{maxProducts}<Tr>{"; the first is pinned"}</Tr><Tr>{shopping ? ", and you can pin up to 3 at once while live" : ""}</Tr>)</span> {errors.productIds && <span className="text-danger-600">— {errors.productIds}</span>}</legend>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {products.map((p) => (
                      <Checkbox key={p.id} tone="light" label={p.title} checked={f.productIds.includes(p.id)} disabled={!f.productIds.includes(p.id) && f.productIds.length >= maxProducts}
                        onChange={(e) => setF({ ...f, productIds: e.target.checked ? [...f.productIds, p.id] : f.productIds.filter((x) => x !== p.id) })} />
                    ))}
                  </div>
                </fieldset>
              )}
              {competitions.length > 0 && (
                <Field tone="light" label={tr("Linked competition")} optional>
                  {(p) => <Select {...p} tone="light" value={f.competitionId} onChange={(e) => setF({ ...f, competitionId: e.target.value })}><option value="">{tr("None")}</option>{competitions.map((c) => <option key={c.id} value={c.id}><Tr>{String(c.title ?? "")}</Tr></option>)}</Select>}
                </Field>
              )}
              <Checkbox tone="light" label={tr("18+ only (viewers must be signed in adults)")} checked={f.ageRestricted} onChange={(e) => setF({ ...f, ageRestricted: e.target.checked })} />
              {shopping && (
                <fieldset className="space-y-2 rounded-2xl bg-ink-50 p-3">
                  <legend className="px-1 text-sm font-medium text-ink-800"><Tr>{"Disclosures shown to viewers"}</Tr></legend>
                  <Checkbox tone="light" label={tr("Paid partnership (someone is paying for this live)")} checked={f.paidPartnership} onChange={(e) => setF({ ...f, paidPartnership: e.target.checked })} />
                  {f.paidPartnership && <Field tone="light" label={tr("Partner name")} error={errors["disclosures.partnerName"]}>{(p) => <Input {...p} tone="light" value={f.partnerName} maxLength={80} onChange={(e) => setF({ ...f, partnerName: e.target.value })} />}</Field>}
                  <Checkbox tone="light" label={tr("Includes gifted products")} checked={f.giftedProducts} onChange={(e) => setF({ ...f, giftedProducts: e.target.checked })} />
                  <Checkbox tone="light" label={tr("Some links earn the host a commission")} checked={f.affiliateLinks} onChange={(e) => setF({ ...f, affiliateLinks: e.target.checked })} />
                </fieldset>
              )}
              {shopping && <Checkbox tone="light" label={tr("Keep a replay for 30 days (you can hide it later)")} checked={f.replayEnabled} onChange={(e) => setF({ ...f, replayEnabled: e.target.checked })} />}
              <Button className="w-full" loading={busy === "create"} disabled={f.title.trim().length < 5 || !f.at} onClick={schedule}><Tr>{"Schedule"}</Tr></Button>
            </div>
          )}
        </Panel>
        <Panel title={tr("Your events")}>
          {data.data.length === 0 ? <EmptyState icon={<Radio className="size-6" aria-hidden />} title={tr("No live events yet")} /> : (
            <ul className="divide-y divide-ink-100">
              {data.data.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink-900"><Tr>{String(e.title ?? "")}</Tr>{shopping && e.broadcastType && e.broadcastType !== "general" && <span className="ms-2 text-xs font-normal text-ink-500"><Tr>{String(LIVE_BROADCAST_LABEL[e.broadcastType as LiveBroadcastType] ?? "")}</Tr></span>}</p>
                    <p className="text-xs text-ink-500">
                      {e.status === "scheduled" ? <><Tr>{"Starts"}</Tr>{" "}<LocalTime iso={e.scheduledAt} /></> : e.startedAt ? <><Tr>{"Started"}</Tr>{" "}<LocalTime iso={e.startedAt} /></> : <LocalTime iso={e.scheduledAt} />}
                      {e.peakViewers > 0 && ` · ${e.peakViewers} peak viewers`}{e.ageRestricted && " · 18+"}{e.stopReason && ` · ${e.stopReason}`}
                    </p>
                  </div>
                  <Badge tone={TONE[e.status] ?? "neutral"}>{e.status}</Badge>
                  {e.status === "scheduled" && <>
                    <Button size="sm" loading={busy === `${e.id}:start`} icon={<Radio className="size-3.5" aria-hidden />} onClick={() => act(e.id, "start", "You're live — subscribers were notified")}><Tr>{"Go live"}</Tr></Button>
                    <Button size="sm" variant="ghost" className="text-ink-500" loading={busy === `${e.id}:cancel`} onClick={() => act(e.id, "cancel", "Event cancelled")}><Tr>{"Cancel"}</Tr></Button>
                  </>}
                  {e.status === "live" && <Button size="sm" variant="outline-light" loading={busy === `${e.id}:end`} onClick={() => act(e.id, "end", "Event ended")}><Tr>{"End event"}</Tr></Button>}
                  {shopping && <Link href={`/studio/${businessId}/live/${e.id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-900 underline"><Gauge className="size-3.5" aria-hidden /><Tr>{"Control room"}</Tr></Link>}
                  <Link href={`/live/${e.id}`} target="_blank" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-700 underline"><Tr>{e.status === "live" ? "Open room & moderate" : "View"}</Tr> <ExternalLink className="size-3.5" aria-hidden /></Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-400"><FlaskConical className="size-3.5" aria-hidden /><Tr>{"Provider:"}</Tr>{" "}{data.provider.name}</p>
        </Panel>
      </div>
    </div>
  );
}

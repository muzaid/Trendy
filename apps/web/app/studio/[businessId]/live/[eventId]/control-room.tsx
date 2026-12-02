"use client";

import { formatMoney, LIVE_LIMITS } from "@vybe/domain";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Captions, ExternalLink, FlaskConical, Pin, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { RoomData } from "@/app/(consumer)/live/[id]/room";
import type { LiveHealth, LiveSummary } from "@/lib/x5-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const STATE: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" | "info" }> = {
  healthy: { label: "Healthy", tone: "success" }, degraded: { label: "Degraded", tone: "warning" }, offline: { label: "No signal", tone: "danger" },
  simulated: { label: "Simulated (not measured)", tone: "info" }, not_live: { label: "Not live", tone: "neutral" },
};

export function ControlRoom({ businessId, eventId, initial, summary }: { businessId: string; eventId: string; initial: RoomData; summary: LiveSummary | null }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const e = initial.event;
  const live = e.status === "live";
  const [health, setHealth] = useState<LiveHealth | null>(null);
  const [pins, setPins] = useState<string[]>(e.pinnedProductIds ?? (e.pinnedProductId ? [e.pinnedProductId] : []));
  const [savingPins, setSavingPins] = useState(false);
  const [captions, setCaptions] = useState<{ id: string; text: string; at: string }[]>([]);
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);

  const poll = useCallback(async () => {
    const [h, c] = await Promise.all([api<LiveHealth>(`/live/${eventId}/health`), api<{ data: typeof captions }>(`/live/${eventId}/captions`)]);
    setHealth(h); setCaptions(c.data);
  }, [eventId]);
  useEffect(() => {
    void poll().catch(() => {});
    if (!live) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void poll().catch(() => {}); }, 10_000);
    return () => clearInterval(t);
  }, [poll, live]);

  async function savePins() {
    setSavingPins(true);
    try { await api(`/live/${eventId}/pins`, { method: "PUT", body: { productIds: pins } }); toast("success", pins.length ? "Pins updated" : "Pins cleared"); router.refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't update pins"); } finally { setSavingPins(false); }
  }
  const move = (i: number, d: -1 | 1) => { const n = [...pins]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; setPins(n); };

  async function sendCaption(ev: FormEvent) {
    ev.preventDefault();
    if (!caption.trim()) return;
    setSending(true);
    try {
      const r = await api<{ held: boolean }>(`/live/${eventId}/captions`, { method: "POST", body: { text: caption } });
      if (r.held) toast("error", tr("That caption was held by moderation and isn't shown."));
      setCaption("");
      await poll();
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't add the caption"); } finally { setSending(false); }
  }
  async function removeCaption(id: string) {
    try { await api(`/live/captions/${id}/remove`, { method: "POST" }); await poll(); } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't remove"); }
  }
  async function setReplay(enabled: boolean) {
    setReplayBusy(true);
    try { await api(`/live/${eventId}/replay`, { method: "PATCH", body: { enabled } }); toast("success", enabled ? "Replay is available" : "Replay hidden"); router.refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't update"); } finally { setReplayBusy(false); }
  }

  const productById = (id: string) => e.products.find((p) => p.id === id);
  const pinsChanged = JSON.stringify(pins) !== JSON.stringify(e.pinnedProductIds ?? []);
  const state = health ? STATE[health.provider.state] ?? { label: health.provider.state, tone: "neutral" as const } : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {/* White backing keeps tinted badges at 4.5:1 on the Studio page background. */}
        <span className="flex flex-wrap gap-2 rounded-full bg-white p-0.5">
          <Badge tone={live ? "success" : e.status === "stopped" ? "danger" : "neutral"}>{e.status}</Badge>
          {e.disclosures?.map((d) => <Badge key={d} tone="info">{d}</Badge>)}
        </span>
        <Link href={`/live/${eventId}`} target="_blank" className="ms-auto inline-flex items-center gap-1 text-sm font-semibold text-ink-800 underline"><Tr>{"Open live room"}</Tr>{" "}<ExternalLink className="size-3.5" aria-hidden /></Link>
        <Link href={`/studio/${businessId}/live`} className="text-sm font-semibold text-ink-700 underline"><Tr>{"All events"}</Tr></Link>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {(live || e.status === "scheduled") && (
          <Panel title={tr("Stream health")}>
            {!health ? <p className="text-sm text-ink-600"><Tr>{"Checking…"}</Tr></p> : (
              <div className="space-y-3 text-sm">
                <p className="flex items-center gap-2"><Tr>{"Provider:"}</Tr>{" "}<Badge tone={state!.tone}>{state!.label}</Badge></p>
                {health.provider.mock && (
                  <p className="flex gap-2 text-ink-600"><FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden /><Tr>{"No video provider is connected, so nothing is ingested or measured. Bitrate and frame rate appear here once a real provider is connected."}</Tr></p>
                )}
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[
                    ["Bitrate", health.provider.bitrateKbps != null ? `${health.provider.bitrateKbps} kbps` : "Not measured"],
                    ["Frame rate", health.provider.framerate != null ? `${health.provider.framerate} fps` : "Not measured"],
                    ["Watching now", String(health.room.viewersNow)], ["Peak viewers", String(health.room.peakViewers)],
                    ["Chat (last 5 min)", String(health.room.chatLast5Min)], ["Removed (last 5 min)", String(health.room.removedLast5Min)],
                  ].map(([k, v]) => <div key={k}><dt className="text-xs text-ink-500"><Tr>{k}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums">{v}</dd></div>)}
                </dl>
                {health.provider.issues.length > 0 && <Alert kind="warning" title={tr("Provider reports")}>{health.provider.issues.join(" · ")}</Alert>}
                <p className="text-xs text-ink-500"><Tr>{"Checked"}</Tr>{" "}<LocalTime iso={health.checkedAt} /><Tr>{live ? " · refreshes every 10 seconds" : ""}</Tr></p>
              </div>
            )}
          </Panel>
        )}

        {(live || e.status === "scheduled") && (
          <Panel title={`Pinned products (up to ${LIVE_LIMITS.maxPins})`}>
            {e.products.length === 0 ? <p className="text-sm text-ink-600"><Tr>{"This event has no products. Add products when you schedule an event."}</Tr></p> : (
              <div className="space-y-3">
                <div className="space-y-1">
                  {e.products.map((p) => (
                    <Checkbox key={p.id} tone="light" checked={pins.includes(p.id)} disabled={!pins.includes(p.id) && pins.length >= LIVE_LIMITS.maxPins}
                      label={<><Tr>{String(p.title ?? "")}</Tr>{p.price && <span className="text-ink-500"> · {formatMoney(p.price.min, p.currency)}</span>}{!p.availability.available && <span className="text-danger-600">{" "}<Tr>{"· unavailable"}</Tr></span>}</>}
                      onChange={(x) => setPins(x.target.checked ? [...pins, p.id] : pins.filter((id) => id !== p.id))} />
                  ))}
                </div>
                {pins.length > 1 && (
                  <ol className="space-y-1 rounded-2xl bg-ink-50 p-3 text-sm" aria-label={tr("Pin order")}>
                    {pins.map((id, i) => (
                      <li key={id} className="flex items-center gap-2">
                        <span className="w-5 text-ink-500">{i + 1}.</span><span className="min-w-0 flex-1 truncate">{productById(id)?.title}</span>
                        <Button size="sm" variant="ghost" aria-label={`Move ${productById(id)?.title} up`} disabled={i === 0} onClick={() => move(i, -1)} icon={<ArrowUp className="size-3.5" aria-hidden />} />
                        <Button size="sm" variant="ghost" aria-label={`Move ${productById(id)?.title} down`} disabled={i === pins.length - 1} onClick={() => move(i, 1)} icon={<ArrowDown className="size-3.5" aria-hidden />} />
                      </li>
                    ))}
                  </ol>
                )}
                <Button icon={<Pin className="size-4" aria-hidden />} loading={savingPins} disabled={!pinsChanged} onClick={savePins}><Tr>{"Save pins"}</Tr></Button>
                <p className="text-xs text-ink-500"><Tr>{"Viewers see each pin with “Sold by"}</Tr>{" "}{e.business.name}<Tr>{"”, the price, and a note if the price changed since you pinned it or the product is unavailable."}</Tr></p>
              </div>
            )}
          </Panel>
        )}

        <Panel title={tr("Captions")}>
          {live ? (
            <form onSubmit={sendCaption} className="flex gap-2">
              <input value={caption} onChange={(x) => setCaption(x.target.value)} maxLength={LIVE_LIMITS.captionMax} aria-label={tr("Caption text")} placeholder={tr("Type what's being said…")}
                className="h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm text-ink-900 ring-1 ring-ink-200 focus:ring-2 focus:ring-ink-950 focus:outline-none" />
              <Button type="submit" loading={sending} disabled={!caption.trim()} icon={<Captions className="size-4" aria-hidden />}><Tr>{"Show"}</Tr></Button>
            </form>
          ) : <p className="text-sm text-ink-600"><Tr>{e.status === "scheduled" ? "Captions can be added once you're live." : "This event has ended."}</Tr></p>}
          <p className="mt-2 text-xs text-ink-500"><Tr>{"Typed by your team (or a captioner on your team) and shown to viewers right away. They become the replay's caption track. Automatic captions need a video provider that offers them."}</Tr></p>
          {captions.length > 0 && (
            <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto text-sm">
              {[...captions].reverse().map((c) => (
                <li key={c.id} className="group flex items-start gap-2">
                  <span className="w-28 shrink-0 text-xs text-ink-500"><LocalTime iso={c.at} style="relative" /></span>
                  <span className="min-w-0 flex-1 text-ink-900">{c.text}</span>
                  <button type="button" onClick={() => void removeCaption(c.id)} aria-label={`Remove caption: ${c.text}`} className="rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-ink-900"><Trash2 className="size-3.5" aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {summary && (
          <Panel title={tr("After the live")}>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {[
                ["Duration", summary.durationMinutes != null ? `${summary.durationMinutes} min` : "—"], ["Peak viewers", summary.peakViewers], ["People who joined", summary.uniqueViewers],
                ["Chat messages", summary.chatMessages], ["Removed messages", summary.removedMessages], ["Captions", summary.captions],
              ].map(([k, v]) => <div key={k as string}><dt className="text-xs text-ink-500"><Tr>{k}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums">{v}</dd></div>)}
            </dl>
            {summary.products.length > 0 && (
              <table className="mt-4 w-full text-sm">
                <caption className="sr-only"><Tr>{"Product taps during the live and the replay"}</Tr></caption>
                <thead className="text-xs text-ink-500"><tr><th scope="col" className="py-1 text-start font-medium"><Tr>{"Product"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Pinned"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Taps (live)"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Taps (replay)"}</Tr></th></tr></thead>
                <tbody className="divide-y divide-ink-100 tabular-nums">
                  {summary.products.map((p) => <tr key={p.productId}><th scope="row" className="py-1.5 text-start font-medium text-ink-900"><Tr>{String(p.title ?? "")}</Tr></th><td className="text-end">{p.pinnedMinutes}{" "}<Tr>{"min"}</Tr></td><td className="text-end">{p.tapsLive}</td><td className="text-end">{p.tapsReplay}</td></tr>)}
                </tbody>
              </table>
            )}
            <p className="mt-3 text-xs text-ink-500">{summary.note}</p>
            <div className={clsx("mt-4 flex flex-wrap items-center gap-3 border-t border-ink-100 pt-4")}>
              {e.status === "ended" ? (
                <>
                  <p className="text-sm text-ink-700"><Tr>{summary.event.replayAvailable ? "The replay is available to viewers for 30 days after the live." : summary.event.replayEnabled ? "The replay window has passed." : "The replay is hidden."}</Tr></p>
                  {summary.event.replayAvailable && <Link href={`/live/${eventId}/replay`} target="_blank" className="text-sm font-semibold text-ink-900 underline"><Tr>{"Watch replay"}</Tr></Link>}
                  <Button size="sm" variant="outline-light" loading={replayBusy} onClick={() => void setReplay(!summary.event.replayEnabled)}><Tr>{summary.event.replayEnabled ? "Hide replay" : "Make replay available"}</Tr></Button>
                </>
              ) : <p className="text-sm text-ink-700"><Tr>{"Stopped events don't have a replay."}</Tr></p>}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

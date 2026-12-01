"use client";

import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { Ban, Captions, FlaskConical, Flag, Info, Octagon, PlayCircle, Radio, Send, Shield, Trash2, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { ReportDialog } from "@/components/video/report-dialog";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";
import type { LivePin } from "@/lib/x5-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface RoomData {
  event: {
    id: string; title: string; description: string; status: string; scheduledAt: string; startedAt: string | null; endedAt: string | null; ageRestricted: boolean;
    business: { name: string; slug: string; logoUrl: string | null; verified: boolean };
    stopReason: string | null; playbackUrl: string | null; simulated: boolean; slowModeSeconds: number; pinnedProductId: string | null;
    products: ProductDto[]; competition: { id: string; title: string } | null; viewers: number; peakViewers: number;
    // X5 (absent when live shopping is switched off)
    broadcastLabel?: string; replay?: boolean; pinnedProductIds?: string[]; pins?: LivePin[]; disclosures?: string[]; replayEnabled?: boolean;
  };
  viewer: { canChat: boolean; timedOutUntil: string | null; isModerator: boolean; blockedKeywords?: string[] };
}
interface ChatMsg { id: string; body: string; createdAt: string; author: { displayName: string; handle: string; userId?: string }; isYours: boolean }

export function LiveRoom({ id, initial, signedIn }: { id: string; initial: RoomData; signedIn: boolean }) {
  const tr = useTr();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState<{ type: "live_event" | "live_message"; id: string } | null>(null);
  const [stop, setStop] = useState(false);
  const [stopReason, setStopReason] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const [captions, setCaptions] = useState<{ id: string; text: string; at: string }[]>([]);
  const [showCaptions, setShowCaptions] = useState(true);
  const e = data.event;
  const live = e.status === "live";

  const refresh = useCallback(async () => {
    const [room, msgs, caps] = await Promise.all([
      api<RoomData>(`/live/${id}`), api<{ data: ChatMsg[] }>(`/live/${id}/chat`),
      api<{ data: { id: string; text: string; at: string }[] }>(`/live/${id}/captions`).catch(() => ({ data: [] })),
    ]);
    setData(room);
    setChat(msgs.data);
    setCaptions(caps.data);
  }, [id]);
  /** X5: unique product taps from the live (counted once per person per product). */
  const tap = (productId: string) => {
    const key = sessionStorage.getItem("vybe-viewer") ?? undefined;
    void fetch(`/api/v1/live/${id}/products/${productId}/tap`, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(key ? { viewerKey: key } : {}) }).catch(() => {});
  };

  // Chat refreshes every 3 s and presence every 15 s while the tab is visible (real-time transport is a later upgrade).
  useEffect(() => {
    void refresh().catch(() => {});
    const t = setInterval(() => { if (document.visibilityState === "visible") void refresh().catch(() => {}); }, 3000);
    const key = sessionStorage.getItem("vybe-viewer") ?? crypto.randomUUID();
    sessionStorage.setItem("vybe-viewer", key);
    const beat = () => { if (document.visibilityState === "visible") void api(`/live/${id}/presence`, { method: "POST", body: { viewerKey: key } }).catch(() => {}); };
    beat();
    const p = setInterval(beat, 15_000);
    return () => { clearInterval(t); clearInterval(p); };
  }, [id, refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat.length]);

  async function send(ev: FormEvent) {
    ev.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const r = await api<{ held: boolean }>(`/live/${id}/chat`, { method: "POST", body: { body } });
      if (r.held) toast("success", tr("Sent for review before it appears."));
      setBody("");
      await refresh();
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't send"); } finally { setSending(false); }
  }
  async function mod(path: string, payload: unknown, ok: string) {
    try { await api(path, { method: payload === undefined ? "POST" : path.includes("/settings") ? "PATCH" : "POST", body: payload }); toast("success", ok); await refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't update"); }
  }

  const pinIds = e.pinnedProductIds ?? (e.pinnedProductId ? [e.pinnedProductId] : []);
  const pinned = pinIds.map((pid) => e.products.find((p) => p.id === pid)).filter((p): p is ProductDto => !!p);
  const latestCaption = captions.at(-1);
  const captionFresh = latestCaption && Date.now() - new Date(latestCaption.at).getTime() < 12_000;
  const price = (p: ProductDto) => (p.price ? formatMoney(p.price.min, p.currency) : "");
  return (
    <div className="mx-auto grid grid-cols-1 max-w-6xl gap-4 px-0 py-0 sm:px-5 sm:py-6 lg:grid-cols-[1fr_360px]">
      <section aria-label={tr("Stream")} className="overflow-hidden bg-black sm:rounded-3xl">
        <div className="relative aspect-video bg-ink-900">
          {live && e.playbackUrl ? (
            <video src={e.playbackUrl} autoPlay muted loop playsInline controls className="size-full object-contain" aria-label={`${e.business.name} live stream`} />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center">
              <div>
                <Radio className="mx-auto size-8 text-ink-400" aria-hidden />
                <p className="mt-2 font-semibold"><Tr>{e.status === "scheduled" ? <><Tr>{"Starts"}</Tr>{" "}<LocalTime iso={e.scheduledAt} /></> : e.status === "stopped" ? (e.stopReason ?? "This stream was stopped.") : e.status === "cancelled" ? "This event was cancelled." : "This event has ended."}</Tr></p>
              </div>
            </div>
          )}
          <div className="absolute top-3 start-3 flex flex-wrap gap-2">
            {live && <span className="inline-flex items-center gap-1 rounded-full bg-danger-600 px-2.5 py-1 text-xs font-bold text-white"><Radio className="size-3" aria-hidden /><Tr>{"LIVE"}</Tr></span>}
            {live && <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white"><Users className="size-3" aria-hidden />{e.viewers}</span>}
            {e.ageRestricted && <span className="rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">18+</span>}
            {e.simulated && live && <span className="inline-flex items-center gap-1 rounded-full bg-warning-500 px-2.5 py-1 text-xs font-bold text-ink-950"><FlaskConical className="size-3" aria-hidden /><Tr>{"Simulated stream (mock provider)"}</Tr></span>}
            {e.broadcastLabel && e.broadcastLabel !== "Live" && <span className="rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">{e.broadcastLabel}</span>}
          </div>
          {live && captions.length > 0 && (
            <button type="button" onClick={() => setShowCaptions(!showCaptions)} aria-pressed={showCaptions}
              className={clsx("absolute top-3 end-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold", showCaptions ? "bg-white text-ink-950" : "bg-black/60 text-white")}><Captions className="size-3.5" aria-hidden /><Tr>{"CC"}</Tr><span className="sr-only">{" "}<Tr>{"captions"}</Tr></span></button>
          )}
          {live && showCaptions && captionFresh && (
            <p className="pointer-events-none absolute inset-x-4 bottom-14 mx-auto w-fit max-w-[90%] rounded-lg bg-black/80 px-3 py-1.5 text-center text-sm font-medium text-white" aria-live="polite">{latestCaption!.text}</p>
          )}
        </div>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xl font-bold"><bdi><Tr>{String(e.title ?? "")}</Tr></bdi></h1>
              <Link href={`/b/${e.business.slug}`} className="text-sm text-ink-300 hover:underline"><bdi>{e.business.name}</bdi></Link>
            </div>
            {signedIn && <Button size="sm" variant="ghost" className="text-ink-300" icon={<Flag className="size-4" aria-hidden />} onClick={() => setReport({ type: "live_event", id })}><Tr>{"Report"}</Tr></Button>}
          </div>
          {e.description && <p className="text-sm text-ink-300"><bdi>{e.description}</bdi></p>}
          {(e.disclosures?.length ?? 0) > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-xs"><Info className="size-3.5 text-ink-300" aria-hidden />{e.disclosures!.map((d) => <span key={d} className="rounded-full bg-white/10 px-2 py-0.5 font-semibold text-ink-100">{d}</span>)}</p>
          )}
          {!live && e.replay && <ButtonLink href={`/live/${id}/replay`} size="sm" variant="secondary" icon={<PlayCircle className="size-4" aria-hidden />}><Tr>{"Watch the replay"}</Tr></ButtonLink>}
          {pinned.length > 0 && (
            <ul className="space-y-2" aria-label={tr("Pinned products")}>
              {pinned.map((p) => {
                const pin = e.pins?.find((x) => x.productId === p.id);
                return (
                  <li key={p.id}>
                    <Link href={`/p/${p.id}`} onClick={() => tap(p.id)} className="flex items-center gap-3 rounded-2xl bg-white/95 p-2.5 text-ink-950">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.images[0] && <img src={p.images[0].url} alt="" className="size-12 rounded-xl object-cover" />}
                      <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-600"><Tr>{"Pinned"}</Tr></span><span className="block truncate font-semibold"><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></span></span>
                      <span className="font-semibold">{price(p)}</span>
                    </Link>
                    {pin && <p className="mt-1 px-1 text-xs text-ink-300">{pin.disclosure}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          {e.competition && <ButtonLink href={`/c/${e.competition.id}`} size="sm" variant="gold" icon={<Trophy className="size-4" aria-hidden />}><bdi>{e.competition.title}</bdi></ButtonLink>}
          {e.products.length > 1 && (
            <div className="flex gap-2 overflow-x-auto">{e.products.filter((p) => !pinIds.includes(p.id)).map((p) => (
              <Link key={p.id} href={`/p/${p.id}`} onClick={() => tap(p.id)} className="shrink-0 rounded-xl bg-white/[0.04] px-3 py-2 text-sm ring-1 ring-white/10 hover:bg-white/10"><bdi><Tr>{String(p.title ?? "")}</Tr></bdi> · {price(p)}</Link>
            ))}</div>
          )}
        </div>
      </section>

      <section aria-label={tr("Chat")} className="flex h-[70dvh] flex-col overflow-hidden bg-white/[0.02] ring-white/10 sm:rounded-3xl sm:ring-1 lg:h-auto lg:max-h-[80dvh]">
        <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <p className="font-semibold"><Tr>{"Chat"}</Tr></p>
          {e.slowModeSeconds > 0 && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-ink-300"><Tr>{"Slow mode ·"}</Tr>{" "}{e.slowModeSeconds}s</span>}
        </header>
        {data.viewer.isModerator && live && (
          <div className="space-y-2 border-b border-white/10 bg-white/[0.03] p-3 text-sm">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-300"><Shield className="size-3.5" aria-hidden /><Tr>{"Moderator tools"}</Tr></p>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label={tr("Slow mode")} className="!h-8 w-36 text-xs" value={String(e.slowModeSeconds)} onChange={(x) => void mod(`/live/${id}/settings`, { slowModeSeconds: Number(x.target.value) }, "Slow mode updated")}>
                {[0, 5, 15, 30, 60].map((n) => <option key={n} value={n}>{n ? `Slow mode ${n}s` : "Slow mode off"}</option>)}
              </Select>
              {e.products.length > 0 && e.pins !== undefined && <span className="text-xs text-ink-300"><Tr>{"Pin up to 3 products from the Studio control room."}</Tr></span>}
              {e.products.length > 0 && e.pins === undefined && (
                <Select aria-label={tr("Pinned product")} className="!h-8 w-40 text-xs" value={e.pinnedProductId ?? ""} onChange={(x) => void mod(`/live/${id}/settings`, { pinnedProductId: x.target.value || null }, "Pinned product updated")}>
                  <option value="">{tr("No pinned product")}</option>
                  {e.products.map((p) => <option key={p.id} value={p.id}><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></option>)}
                </Select>
              )}
              <Button size="sm" variant="danger" icon={<Octagon className="size-3.5" aria-hidden />} onClick={() => setStop(true)}><Tr>{"Emergency stop"}</Tr></Button>
            </div>
            <KeywordEditor initial={data.viewer.blockedKeywords ?? []} onSave={(k) => mod(`/live/${id}/settings`, { blockedKeywords: k }, "Blocked words updated")} />
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
          {chat.length === 0 && <p className="text-center text-sm text-ink-500"><Tr>{live ? "Say hello 👋" : "Chat is closed."}</Tr></p>}
          {chat.map((m) => (
            <div key={m.id} className="group flex items-start gap-2 text-sm">
              <p className="min-w-0 flex-1"><span className={clsx("font-semibold", m.isYours ? "text-volt-400" : "text-ink-200")}><bdi>{m.author.displayName}</bdi></span> <span className="text-ink-100"><bdi>{m.body}</bdi></span></p>
              {data.viewer.isModerator && !m.isYours && (
                <span className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <button onClick={() => void mod(`/live/messages/${m.id}/remove`, undefined, "Message removed")} aria-label={tr("Remove message")} className="rounded p-1 text-ink-400 hover:bg-white/10 hover:text-white"><Trash2 className="size-3.5" /></button>
                  {m.author.userId && <button onClick={() => void mod(`/live/${id}/timeout`, { userId: m.author.userId, minutes: 5 }, `${m.author.displayName} can't chat for 5 minutes`)} aria-label={`Time out ${m.author.displayName} for 5 minutes`} className="rounded p-1 text-ink-400 hover:bg-white/10 hover:text-white"><Ban className="size-3.5" /></button>}
                </span>
              )}
              {!data.viewer.isModerator && signedIn && !m.isYours && (
                <button onClick={() => setReport({ type: "live_message", id: m.id })} aria-label={tr("Report message")} className="shrink-0 rounded p-1 text-ink-500 opacity-0 group-hover:opacity-100 hover:text-white focus:opacity-100"><Flag className="size-3.5" /></button>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        {data.viewer.canChat ? (
          <form onSubmit={send} className="flex gap-2 border-t border-white/10 p-3">
            <input value={body} onChange={(x) => setBody(x.target.value)} maxLength={200} aria-label={tr("Chat message")} placeholder={tr("Say something…")}
              className="h-10 min-w-0 flex-1 rounded-full bg-white/[0.04] px-4 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
            <Button type="submit" size="sm" loading={sending} disabled={!body.trim()} icon={<Send className="size-4" aria-hidden />} aria-label={tr("Send")}><Tr>{"Send"}</Tr></Button>
          </form>
        ) : (
          <p className="border-t border-white/10 p-3 text-center text-sm text-ink-400">
            <Tr>{!signedIn ? <Link href={`/login?next=/live/${id}`} className="font-semibold text-volt-400 underline"><Tr>{"Log in to chat"}</Tr></Link>
              : data.viewer.timedOutUntil ? <><Tr>{"A moderator paused your chat until"}</Tr>{" "}<LocalTime iso={data.viewer.timedOutUntil} /></> : live ? "You can't chat right now." : "Chat is closed."}</Tr>
          </p>
        )}
      </section>

      {report && <ReportDialog open onClose={() => setReport(null)} targetType={report.type} targetId={report.id} />}
      <Dialog open={stop} onClose={() => setStop(false)} title={tr("Stop this stream now?")}>
        <div className="space-y-3 p-5">
          <p className="text-sm text-ink-300"><Tr>{"The stream ends immediately for everyone and can't be restarted. Use this for safety issues."}</Tr></p>
          <input value={stopReason} onChange={(x) => setStopReason(x.target.value)} aria-label={tr("Reason")} placeholder={tr("Reason (recorded in the audit log)")} className="h-10 w-full rounded-xl bg-white/[0.04] px-3 text-sm ring-1 ring-white/10" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStop(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button variant="danger" disabled={stopReason.trim().length < 5} onClick={async () => { await mod(`/live/${id}/emergency-stop`, { reason: stopReason }, "Stream stopped"); setStop(false); }}><Tr>{"Stop stream"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function KeywordEditor({ initial, onSave }: { initial: string[]; onSave: (k: string[]) => void }) {
  const tr = useTr();
  const [text, setText] = useState(initial.join(", "));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(text.split(",").map((s) => s.trim()).filter((s) => s.length >= 2).slice(0, 50)); }} className="flex gap-2">
      <input value={text} onChange={(e) => setText(e.target.value)} aria-label={tr("Blocked words")} placeholder={tr("Blocked words, comma separated")} className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.04] px-2 text-xs ring-1 ring-white/10" />
      <Button type="submit" size="sm" variant="secondary"><Tr>{"Save"}</Tr></Button>
    </form>
  );
}

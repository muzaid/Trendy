"use client";

import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { Ban, FlaskConical, Flag, Octagon, Radio, Send, Shield, Trash2, Trophy, Users } from "lucide-react";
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

export interface RoomData {
  event: {
    id: string; title: string; description: string; status: string; scheduledAt: string; startedAt: string | null; endedAt: string | null; ageRestricted: boolean;
    business: { name: string; slug: string; logoUrl: string | null; verified: boolean };
    stopReason: string | null; playbackUrl: string | null; simulated: boolean; slowModeSeconds: number; pinnedProductId: string | null;
    products: ProductDto[]; competition: { id: string; title: string } | null; viewers: number; peakViewers: number;
  };
  viewer: { canChat: boolean; timedOutUntil: string | null; isModerator: boolean; blockedKeywords?: string[] };
}
interface ChatMsg { id: string; body: string; createdAt: string; author: { displayName: string; handle: string; userId?: string }; isYours: boolean }

export function LiveRoom({ id, initial, signedIn }: { id: string; initial: RoomData; signedIn: boolean }) {
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState<{ type: "live_event" | "live_message"; id: string } | null>(null);
  const [stop, setStop] = useState(false);
  const [stopReason, setStopReason] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const e = data.event;
  const live = e.status === "live";

  const refresh = useCallback(async () => {
    const [room, msgs] = await Promise.all([api<RoomData>(`/live/${id}`), api<{ data: ChatMsg[] }>(`/live/${id}/chat`)]);
    setData(room);
    setChat(msgs.data);
  }, [id]);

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
      if (r.held) toast("success", "Sent for review before it appears.");
      setBody("");
      await refresh();
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't send"); } finally { setSending(false); }
  }
  async function mod(path: string, payload: unknown, ok: string) {
    try { await api(path, { method: payload === undefined ? "POST" : path.includes("/settings") ? "PATCH" : "POST", body: payload }); toast("success", ok); await refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't update"); }
  }

  const pinned = e.products.find((p) => p.id === e.pinnedProductId) ?? null;
  const price = (p: ProductDto) => (p.price ? formatMoney(p.price.min, p.currency) : "");
  return (
    <div className="mx-auto grid max-w-6xl gap-4 px-0 py-0 sm:px-5 sm:py-6 lg:grid-cols-[1fr_360px]">
      <section aria-label="Stream" className="overflow-hidden bg-black sm:rounded-3xl">
        <div className="relative aspect-video bg-ink-900">
          {live && e.playbackUrl ? (
            <video src={e.playbackUrl} autoPlay muted loop playsInline controls className="size-full object-contain" aria-label={`${e.business.name} live stream`} />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center">
              <div>
                <Radio className="mx-auto size-8 text-ink-400" aria-hidden />
                <p className="mt-2 font-semibold">{e.status === "scheduled" ? <>Starts <LocalTime iso={e.scheduledAt} /></> : e.status === "stopped" ? (e.stopReason ?? "This stream was stopped.") : e.status === "cancelled" ? "This event was cancelled." : "This event has ended."}</p>
              </div>
            </div>
          )}
          <div className="absolute top-3 start-3 flex flex-wrap gap-2">
            {live && <span className="inline-flex items-center gap-1 rounded-full bg-danger-600 px-2.5 py-1 text-xs font-bold text-white"><Radio className="size-3" aria-hidden />LIVE</span>}
            {live && <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white"><Users className="size-3" aria-hidden />{e.viewers}</span>}
            {e.ageRestricted && <span className="rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">18+</span>}
            {e.simulated && live && <span className="inline-flex items-center gap-1 rounded-full bg-warning-500 px-2.5 py-1 text-xs font-bold text-ink-950"><FlaskConical className="size-3" aria-hidden />Simulated stream (mock provider)</span>}
          </div>
        </div>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xl font-bold">{e.title}</h1>
              <Link href={`/b/${e.business.slug}`} className="text-sm text-ink-300 hover:underline">{e.business.name}</Link>
            </div>
            {signedIn && <Button size="sm" variant="ghost" className="text-ink-300" icon={<Flag className="size-4" aria-hidden />} onClick={() => setReport({ type: "live_event", id })}>Report</Button>}
          </div>
          {e.description && <p className="text-sm text-ink-300">{e.description}</p>}
          {pinned && (
            <Link href={`/p/${pinned.id}`} className="flex items-center gap-3 rounded-2xl bg-white/95 p-2.5 text-ink-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {pinned.images[0] && <img src={pinned.images[0].url} alt="" className="size-12 rounded-xl object-cover" />}
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-600">Pinned</span><span className="block truncate font-semibold">{pinned.title}</span></span>
              <span className="font-semibold">{price(pinned)}</span>
            </Link>
          )}
          {e.competition && <ButtonLink href={`/c/${e.competition.id}`} size="sm" variant="gold" icon={<Trophy className="size-4" aria-hidden />}>{e.competition.title}</ButtonLink>}
          {e.products.length > 1 && (
            <div className="flex gap-2 overflow-x-auto">{e.products.filter((p) => p.id !== e.pinnedProductId).map((p) => (
              <Link key={p.id} href={`/p/${p.id}`} className="shrink-0 rounded-xl bg-white/[0.04] px-3 py-2 text-sm ring-1 ring-white/10 hover:bg-white/10">{p.title} · {price(p)}</Link>
            ))}</div>
          )}
        </div>
      </section>

      <section aria-label="Chat" className="flex h-[70dvh] flex-col overflow-hidden bg-white/[0.02] ring-white/10 sm:rounded-3xl sm:ring-1 lg:h-auto lg:max-h-[80dvh]">
        <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <p className="font-semibold">Chat</p>
          {e.slowModeSeconds > 0 && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-ink-300">Slow mode · {e.slowModeSeconds}s</span>}
        </header>
        {data.viewer.isModerator && live && (
          <div className="space-y-2 border-b border-white/10 bg-white/[0.03] p-3 text-sm">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-300"><Shield className="size-3.5" aria-hidden />Moderator tools</p>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Slow mode" className="!h-8 w-36 text-xs" value={String(e.slowModeSeconds)} onChange={(x) => void mod(`/live/${id}/settings`, { slowModeSeconds: Number(x.target.value) }, "Slow mode updated")}>
                {[0, 5, 15, 30, 60].map((n) => <option key={n} value={n}>{n ? `Slow mode ${n}s` : "Slow mode off"}</option>)}
              </Select>
              {e.products.length > 0 && (
                <Select aria-label="Pinned product" className="!h-8 w-40 text-xs" value={e.pinnedProductId ?? ""} onChange={(x) => void mod(`/live/${id}/settings`, { pinnedProductId: x.target.value || null }, "Pinned product updated")}>
                  <option value="">No pinned product</option>
                  {e.products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </Select>
              )}
              <Button size="sm" variant="danger" icon={<Octagon className="size-3.5" aria-hidden />} onClick={() => setStop(true)}>Emergency stop</Button>
            </div>
            <KeywordEditor initial={data.viewer.blockedKeywords ?? []} onSave={(k) => mod(`/live/${id}/settings`, { blockedKeywords: k }, "Blocked words updated")} />
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
          {chat.length === 0 && <p className="text-center text-sm text-ink-500">{live ? "Say hello 👋" : "Chat is closed."}</p>}
          {chat.map((m) => (
            <div key={m.id} className="group flex items-start gap-2 text-sm">
              <p className="min-w-0 flex-1"><span className={clsx("font-semibold", m.isYours ? "text-volt-400" : "text-ink-200")}>{m.author.displayName}</span> <span className="text-ink-100">{m.body}</span></p>
              {data.viewer.isModerator && !m.isYours && (
                <span className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <button onClick={() => void mod(`/live/messages/${m.id}/remove`, undefined, "Message removed")} aria-label="Remove message" className="rounded p-1 text-ink-400 hover:bg-white/10 hover:text-white"><Trash2 className="size-3.5" /></button>
                  {m.author.userId && <button onClick={() => void mod(`/live/${id}/timeout`, { userId: m.author.userId, minutes: 5 }, `${m.author.displayName} can't chat for 5 minutes`)} aria-label={`Time out ${m.author.displayName} for 5 minutes`} className="rounded p-1 text-ink-400 hover:bg-white/10 hover:text-white"><Ban className="size-3.5" /></button>}
                </span>
              )}
              {!data.viewer.isModerator && signedIn && !m.isYours && (
                <button onClick={() => setReport({ type: "live_message", id: m.id })} aria-label="Report message" className="shrink-0 rounded p-1 text-ink-500 opacity-0 group-hover:opacity-100 hover:text-white focus:opacity-100"><Flag className="size-3.5" /></button>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        {data.viewer.canChat ? (
          <form onSubmit={send} className="flex gap-2 border-t border-white/10 p-3">
            <input value={body} onChange={(x) => setBody(x.target.value)} maxLength={200} aria-label="Chat message" placeholder="Say something…"
              className="h-10 min-w-0 flex-1 rounded-full bg-white/[0.04] px-4 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
            <Button type="submit" size="sm" loading={sending} disabled={!body.trim()} icon={<Send className="size-4" aria-hidden />} aria-label="Send">Send</Button>
          </form>
        ) : (
          <p className="border-t border-white/10 p-3 text-center text-sm text-ink-400">
            {!signedIn ? <Link href={`/login?next=/live/${id}`} className="font-semibold text-volt-400 underline">Log in to chat</Link>
              : data.viewer.timedOutUntil ? <>A moderator paused your chat until <LocalTime iso={data.viewer.timedOutUntil} /></> : live ? "You can't chat right now." : "Chat is closed."}
          </p>
        )}
      </section>

      {report && <ReportDialog open onClose={() => setReport(null)} targetType={report.type} targetId={report.id} />}
      <Dialog open={stop} onClose={() => setStop(false)} title="Stop this stream now?">
        <div className="space-y-3 p-5">
          <p className="text-sm text-ink-300">The stream ends immediately for everyone and can&apos;t be restarted. Use this for safety issues.</p>
          <input value={stopReason} onChange={(x) => setStopReason(x.target.value)} aria-label="Reason" placeholder="Reason (recorded in the audit log)" className="h-10 w-full rounded-xl bg-white/[0.04] px-3 text-sm ring-1 ring-white/10" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStop(false)}>Cancel</Button>
            <Button variant="danger" disabled={stopReason.trim().length < 5} onClick={async () => { await mod(`/live/${id}/emergency-stop`, { reason: stopReason }, "Stream stopped"); setStop(false); }}>Stop stream</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function KeywordEditor({ initial, onSave }: { initial: string[]; onSave: (k: string[]) => void }) {
  const [text, setText] = useState(initial.join(", "));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(text.split(",").map((s) => s.trim()).filter((s) => s.length >= 2).slice(0, 50)); }} className="flex gap-2">
      <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Blocked words" placeholder="Blocked words, comma separated" className="h-8 min-w-0 flex-1 rounded-lg bg-white/[0.04] px-2 text-xs ring-1 ring-white/10" />
      <Button type="submit" size="sm" variant="secondary">Save</Button>
    </form>
  );
}

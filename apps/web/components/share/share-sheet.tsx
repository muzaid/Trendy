"use client";

import type { ShareChannel } from "@vybe/domain";
import clsx from "clsx";
import { Camera, Check, Copy, Download, Ghost, Layers, Link2, Mail, MessageCircle, MessageSquare, Music2, QrCode, Send, Share2, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { SaveVideoRow } from "@/components/video/save-video";
import { copyText } from "@/lib/clipboard";
import { captionFor, hashtagsOf, MULTI_PLATFORMS, PLATFORMS, trackedUrl, type Platform, type SharePayload } from "@/lib/share-platforms";
import type { VideoDto } from "@/lib/types";

export interface ShareTarget {
  /** Site path ("/v/…") or absolute URL. */
  path: string;
  title: string;
  /** Default message; people can edit it before sharing. */
  text: string;
  image?: string | null;
  /** When set, shares are counted per platform for this video (Studio → Analytics). */
  videoId?: string;
  /** Enables "Save video" (watermarked copy) for posting on Instagram / TikTok / Snapchat. */
  video?: VideoDto;
}

const ICONS: Partial<Record<ShareChannel, typeof Send>> = {
  whatsapp: MessageCircle, instagram: Camera, tiktok: Music2, snapchat: Ghost, telegram: Send, messenger: MessageCircle,
  sms: MessageSquare, email: Mail, copy: Link2, qr: QrCode, native: Share2,
};
const LETTERS: Partial<Record<ShareChannel, string>> = { x: "𝕏", facebook: "f", linkedin: "in" };

function Tile({ p, selected, done, onClick }: { p: Platform; selected?: boolean; done?: boolean; onClick: () => void }) {
  const Icon = ICONS[p.id];
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className="group flex flex-col items-center gap-1.5 rounded-2xl p-1.5 text-center outline-offset-2">
      <span className={clsx("relative grid size-14 place-items-center rounded-2xl shadow-card transition group-hover:scale-105 group-active:scale-95", selected && "ring-3 ring-volt-400 ring-offset-2 ring-offset-ink-950")}
        style={{ background: p.bg, color: p.fg }}>
        {Icon ? <Icon className="size-6" aria-hidden /> : <span className="text-xl font-black" aria-hidden>{LETTERS[p.id]}</span>}
        {(selected || done) && <span className="absolute -end-1 -top-1 grid size-5 place-items-center rounded-full bg-volt-400 text-ink-950"><Check className="size-3.5" aria-hidden /></span>}
      </span>
      <span className="w-full truncate text-[11.5px] font-medium text-ink-200"><Tr>{p.name}</Tr></span>
    </button>
  );
}

/**
 * One place to share anything on VYBE: every major platform as a tile, an editable message tuned per platform,
 * a QR code, the watermarked video for camera apps, and "Share to several" (pick platforms, then one tap each).
 * `kit` adds per-platform captions to copy, for businesses planning a post.
 */
export function ShareSheet({ target, open, onClose, onShared, kit = false }: { target: ShareTarget; open: boolean; onClose: () => void; onShared?: (channel: ShareChannel) => void; kit?: boolean }) {
  const tr = useTr();
  const toast = useToast();
  const url = useMemo(() => (typeof window === "undefined" ? target.path : target.path.startsWith("http") ? target.path : `${window.location.origin}${target.path}`), [target.path]);
  const [text, setText] = useState(target.text);
  const [multi, setMulti] = useState(false);
  const [picked, setPicked] = useState<ShareChannel[]>([]);
  const [queue, setQueue] = useState<ShareChannel[] | null>(null);
  const [done, setDone] = useState<ShareChannel[]>([]);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => { if (open) { setText(target.text); setDone([]); setQueue(null); setMulti(false); setPicked([]); setShowQr(false); } }, [open, target.text]);

  const payload: SharePayload = { url, title: target.title, text, hashtags: hashtagsOf(`${target.text} ${text}`) };

  function record(channel: ShareChannel) {
    setDone((d) => (d.includes(channel) ? d : [...d, channel]));
    if (target.videoId) void fetch(`/api/v1/videos/${target.videoId}/shares`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel }) }).catch(() => {});
    onShared?.(channel);
  }

  async function go(p: Platform) {
    if (p.kind === "copy") {
      if (await copyText(trackedUrl(url, "copy"))) { toast("success", tr("Link copied")); record("copy"); } else toast("error", tr("Couldn't copy the link"));
      return;
    }
    if (p.kind === "qr") {
      setShowQr(true);
      if (!qr) setQr(await QRCode.toDataURL(trackedUrl(url, "qr"), { margin: 1, width: 640, color: { dark: "#080915", light: "#ffffff" } }));
      return;
    }
    if (p.kind === "native") {
      if (!navigator.share) { toast("error", tr("This browser has no share menu. Pick an app above.")); return; }
      try { await navigator.share({ title: target.title, text, url: trackedUrl(url, "native") }); record("native"); } catch { /* dismissed */ }
      return;
    }
    if (p.kind === "app" || p.copiesCaption) {
      // These apps don't take a prefilled caption from a link: copy it so it's one paste away.
      const ok = await copyText(captionFor(p.id, payload));
      toast(ok ? "success" : "error", ok ? tr("Caption copied. Paste it in the app.") : tr("Couldn't copy the caption"));
    }
    window.open(p.href!(payload), "_blank", "noopener,noreferrer");
    record(p.id);
  }

  function nextInQueue() {
    if (!queue?.length) return;
    const [head, ...rest] = queue;
    void go(PLATFORMS.find((p) => p.id === head)!);
    setQueue(rest);
  }

  async function copyAllCaptions() {
    const all = MULTI_PLATFORMS.map((p) => `— ${p.name} —\n${captionFor(p.id, payload)}`).join("\n\n");
    if (await copyText(all)) toast("success", tr("All captions copied"));
  }

  return (
    <Dialog open={open} onClose={onClose} title={tr("Share")} variant="sheet">
      <div className="space-y-5 p-5">
        <div className="flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10">
          {target.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={target.image} alt="" className="h-16 w-12 shrink-0 rounded-lg object-cover" />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold"><bdi>{target.title}</bdi></p>
            <p className="truncate text-xs text-ink-400" dir="ltr">{url.replace(/^https?:\/\//, "")}</p>
          </div>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-ink-300"><Tr>{"Your message"}</Tr></span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} dir="auto"
            className="mt-1.5 w-full resize-none rounded-xl bg-white/[0.04] px-3 py-2 text-sm ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-volt-400" />
        </label>

        {!queue ? (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{multi ? <Tr>{"Pick the apps to share to"}</Tr> : <Tr>{"Share to"}</Tr>}</p>
              <button type="button" onClick={() => { setMulti((m) => !m); setPicked([]); }} aria-pressed={multi}
                className={clsx("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ring-1", multi ? "bg-volt-400 text-ink-950 ring-volt-400" : "text-ink-200 ring-white/15 hover:bg-white/5")}>
                <Layers className="size-3.5" aria-hidden /><Tr>{"Share to several"}</Tr>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1 sm:grid-cols-5">
              {(multi ? MULTI_PLATFORMS : PLATFORMS).map((p) => (
                <Tile key={p.id} p={p} done={!multi && done.includes(p.id)} selected={multi && picked.includes(p.id)}
                  onClick={() => (multi ? setPicked((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id])) : void go(p))} />
              ))}
            </div>
            {multi && (
              <button type="button" disabled={picked.length < 2} onClick={() => { setQueue(picked); setDone([]); }}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-volt-400 py-3 text-sm font-bold text-ink-950 disabled:opacity-40">
                <Sparkles className="size-4" aria-hidden />{picked.length < 2 ? <Tr>{"Pick at least 2 apps"}</Tr> : <>{tr("Share to")} {picked.length}</>}
              </button>
            )}
          </>
        ) : (
          <div className="space-y-3 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10" aria-live="polite">
            <p className="text-sm font-semibold"><Tr>{"One tap per app. Your message is ready in each."}</Tr></p>
            <div className="flex flex-wrap gap-2">
              {[...done.filter((d) => picked.includes(d)), ...queue].map((id) => {
                const p = PLATFORMS.find((x) => x.id === id)!;
                const isDone = done.includes(id);
                return <span key={id} className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", isDone ? "bg-volt-400/15 text-volt-400" : "bg-white/10 text-ink-200")}>{isDone && <Check className="size-3" aria-hidden />}<Tr>{p.name}</Tr></span>;
              })}
            </div>
            {queue.length ? (
              <button type="button" onClick={nextInQueue} className="flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-bold"
                style={{ background: PLATFORMS.find((p) => p.id === queue[0])!.bg, color: PLATFORMS.find((p) => p.id === queue[0])!.fg }}>
                {tr("Open")} <Tr>{PLATFORMS.find((p) => p.id === queue[0])!.name}</Tr> ({done.filter((d) => picked.includes(d)).length + 1}/{picked.length})
              </button>
            ) : (
              <p className="flex items-center gap-2 text-sm font-semibold text-volt-400"><Check className="size-4" aria-hidden /><Tr>{"Shared everywhere you picked."}</Tr></p>
            )}
            <button type="button" onClick={() => { setQueue(null); setMulti(false); }} className="text-xs text-ink-300 underline"><Tr>{"Back to all apps"}</Tr></button>
          </div>
        )}

        {showQr && (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-4 text-ink-950">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={tr("QR code for this link")} className="size-48" />
            ) : <div className="size-48 animate-pulse rounded-xl bg-ink-100" />}
            <p className="text-center text-xs text-ink-600"><Tr>{"Scan to open. Print it for your shop, menu or packaging."}</Tr></p>
            {qr && <a href={qr} download="vybe-qr.png" onClick={() => record("qr")} className="inline-flex items-center gap-1.5 rounded-full bg-ink-950 px-4 py-2 text-xs font-semibold text-white"><Download className="size-3.5" aria-hidden /><Tr>{"Download QR code"}</Tr></a>}
          </div>
        )}

        {target.video && (
          <div className="rounded-2xl ring-1 ring-white/10">
            <SaveVideoRow v={target.video} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-start text-sm font-medium hover:bg-white/5" />
            <p className="px-4 pb-3 text-xs text-ink-400"><Tr>{"For Instagram, TikTok and Snapchat: save the video with the VYBE watermark, then post it with the copied caption."}</Tr></p>
          </div>
        )}

        {kit && (
          <section className="space-y-3" aria-label={tr("Captions for each platform")}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold"><Tr>{"Captions for each platform"}</Tr></p>
              <button type="button" onClick={() => void copyAllCaptions()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-volt-400"><Copy className="size-3.5" aria-hidden /><Tr>{"Copy all"}</Tr></button>
            </div>
            {MULTI_PLATFORMS.map((p) => (
              <div key={p.id} className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold"><Tr>{p.name}</Tr></span>
                  <button type="button" onClick={async () => { if (await copyText(captionFor(p.id, payload))) toast("success", tr("Caption copied")); }} className="inline-flex items-center gap-1 text-xs text-ink-300 hover:text-white"><Copy className="size-3" aria-hidden /><Tr>{"Copy"}</Tr></button>
                </div>
                <p className="line-clamp-4 text-xs whitespace-pre-line text-ink-300" dir="auto">{captionFor(p.id, payload)}</p>
              </div>
            ))}
            <p className="text-[11px] text-ink-500"><Tr>{"Links carry where they were shared (utm_source), so your website analytics can tell the platforms apart."}</Tr></p>
          </section>
        )}
      </div>
    </Dialog>
  );
}

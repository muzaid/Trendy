"use client";

import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { BadgeCheck, FlaskConical, Info } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { LocalTime } from "@/components/ui/local-time";
import type { LiveReplay } from "@/lib/x5-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function ReplayPlayer({ replay: r }: { replay: LiveReplay }) {
  const tr = useTr();
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  // The mock provider loops a short business video, so replay time can't map to the live's timeline;
  // seeking and "pinned now" only make sense with a real recording.
  const timed = !r.simulated;
  const seek = (s: number) => { if (video.current && timed) { video.current.currentTime = s; void video.current.play().catch(() => {}); } };
  const pinnedNow = timed ? r.pins.filter((p) => t >= p.from && (p.to === null || t < p.to)).map((p) => p.productId) : [];
  const tap = (productId: string) => {
    void fetch(`/api/v1/live/${r.id}/products/${productId}/tap`, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
  };

  return (
    <div className="mx-auto grid grid-cols-1 max-w-6xl gap-4 py-0 sm:px-5 sm:py-6 lg:grid-cols-[1fr_340px]">
      <section aria-label={tr("Replay")} className="overflow-hidden bg-black sm:rounded-3xl">
        <div className="relative aspect-video bg-ink-900">
          {r.playbackUrl ? (
            <video ref={video} src={r.playbackUrl} controls playsInline className="size-full object-contain" aria-label={`Replay of ${r.title}`} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}>
              {r.captionsUrl && timed && <track kind="captions" src={r.captionsUrl} srcLang="en" label={tr("Captions")} default />}
            </video>
          ) : <p className="grid size-full place-items-center text-sm text-ink-300"><Tr>{"No recording is available for this event."}</Tr></p>}
          {r.simulated && <span className="absolute top-3 start-3 inline-flex items-center gap-1 rounded-full bg-warning-500 px-2.5 py-1 text-xs font-bold text-ink-950"><FlaskConical className="size-3" aria-hidden /><Tr>{"Simulated replay (mock provider)"}</Tr></span>}
        </div>
        <div className="space-y-3 p-4">
          <p className="text-xs font-semibold text-ink-300">{r.broadcastLabel}{" "}<Tr>{"· Replay ·"}</Tr>{" "}<LocalTime iso={r.startedAt} style="date" /> · {clock(r.durationSeconds)}</p>
          <h1 className="font-display text-xl font-bold"><bdi><Tr>{String(r.title ?? "")}</Tr></bdi></h1>
          <Link href={`/b/${r.business.slug}`} className="inline-flex items-center gap-1 text-sm text-ink-300 hover:underline"><bdi>{r.business.name}</bdi>{r.business.verified && <BadgeCheck className="size-4 fill-volt-400 text-ink-950" aria-label={tr("Verified business")} />}</Link>
          {r.description && <p className="text-sm text-ink-300"><bdi>{r.description}</bdi></p>}
          {r.disclosures.length > 0 && <p className="flex flex-wrap items-center gap-2 text-xs"><Info className="size-3.5 text-ink-300" aria-hidden />{r.disclosures.map((d) => <span key={d} className="rounded-full bg-white/10 px-2 py-0.5 font-semibold text-ink-100">{d}</span>)}</p>}
          {r.simulated && <p className="text-xs text-ink-400"><Tr>{"No video provider is connected, so the stream wasn't recorded: this plays one of"}</Tr>{" "}<bdi>{r.business.name}</bdi><Tr>{"'s videos. The chat, captions and products below are the real ones from the live."}</Tr></p>}
          {r.products.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold"><Tr>{"Featured in this live"}</Tr></h2>
              <p className="text-xs text-ink-400"><Tr>{"Prices are today's, sold by"}</Tr>{" "}<bdi>{r.business.name}</bdi><Tr>{". Check the product page before you buy."}</Tr></p>
              <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {r.products.map((p) => {
                  const pins = r.pins.filter((x) => x.productId === p.id);
                  return (
                    <li key={p.id} className={clsx("rounded-2xl p-2.5 ring-1", pinnedNow.includes(p.id) ? "bg-white text-ink-950 ring-white" : "bg-white/[0.04] ring-white/10")}>
                      <Link href={`/p/${p.id}`} onClick={() => tap(p.id)} className="flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.images[0] && <img src={p.images[0].url} alt="" className="size-11 rounded-xl object-cover" />}
                        <span className="min-w-0 flex-1"><span className="block truncate font-semibold"><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></span><span className="text-sm opacity-80">{p.price ? formatMoney(p.price.min, p.currency) : ""}<Tr>{!p.availability.available && " · unavailable"}</Tr></span></span>
                      </Link>
                      {pins.length > 0 && (
                        <p className="mt-1.5 flex flex-wrap gap-1 text-xs">
                          <span className="opacity-70"><Tr>{"Pinned at"}</Tr></span>
                          {pins.map((x) => timed
                            ? <button key={x.from} type="button" onClick={() => seek(x.from)} className="rounded bg-current/10 px-1.5 font-semibold underline">{clock(x.from)}</button>
                            : <span key={x.from} className="font-semibold">{clock(x.from)}</span>)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <p className="text-xs text-ink-500"><Tr>{"Available until"}</Tr>{" "}<LocalTime iso={r.availableUntil} style="date" />.{r.captionsUrl && <> <a href={r.captionsUrl} className="underline"><Tr>{"Download the captions (WebVTT)"}</Tr></a></>}</p>
        </div>
      </section>

      <section aria-label={tr("Chat replay")} className="flex h-[60dvh] flex-col overflow-hidden bg-white/[0.02] ring-white/10 sm:rounded-3xl sm:ring-1 lg:h-auto lg:max-h-[80dvh]">
        <header className="border-b border-white/10 px-4 py-3"><h2 className="font-semibold"><Tr>{"Chat replay"}</Tr></h2></header>
        <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-sm">
          {r.chat.length === 0 && <li className="text-center text-ink-500"><Tr>{"No chat messages."}</Tr></li>}
          {r.chat.map((m) => (
            <li key={m.id} className={clsx("flex gap-2", timed && m.at > t && "opacity-40")}>
              {timed ? <button type="button" onClick={() => seek(m.at)} className="w-10 shrink-0 text-start text-xs text-ink-400 underline" aria-label={`Jump to ${clock(m.at)}`}>{clock(m.at)}</button>
                : <span className="w-10 shrink-0 text-xs text-ink-400">{clock(m.at)}</span>}
              <p className="min-w-0"><span className="font-semibold text-ink-200">{m.author}</span> <span className="text-ink-100"><bdi>{m.body}</bdi></span></p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

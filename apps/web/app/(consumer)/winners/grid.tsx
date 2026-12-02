"use client";

import { formatMoney, ordinal } from "@vybe/domain";
import clsx from "clsx";
import { BadgeCheck, MapPin, Trophy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { api } from "@/lib/api";
import { labelTone, type WinnerCard } from "@/lib/fulfillment-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { CountryName } from "@/components/i18n/country";

const TONE: Record<ReturnType<typeof labelTone>, string> = {
  success: "bg-success-500/15 text-success-500 ring-success-500/30",
  warning: "bg-gold-400/15 text-gold-400 ring-gold-500/30",
  danger: "bg-danger-500/15 text-danger-500 ring-danger-500/30",
  info: "bg-info-500/15 text-info-500 ring-info-500/30",
  neutral: "bg-white/10 text-ink-300 ring-white/10",
};

export function WinnerGrid({ initial, nextCursor, query }: { initial: WinnerCard[]; nextCursor: string | null; query: string }) {
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(nextCursor);
  const [busy, setBusy] = useState(false);
  async function more() {
    if (!cursor) return;
    setBusy(true);
    try {
      const p = new URLSearchParams(query);
      p.set("cursor", cursor);
      const r = await api<{ data: WinnerCard[]; nextCursor: string | null }>(`/winners?${p}`);
      setItems((s) => [...s, ...r.data]);
      setCursor(r.nextCursor);
    } finally { setBusy(false); }
  }
  return (
    <>
      <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((w) => <Card key={w.id} w={w} />)}
      </ul>
      {cursor && <div className="mt-6 flex justify-center"><Button variant="secondary" loading={busy} onClick={more}><Tr>{"Show more winners"}</Tr></Button></div>}
    </>
  );
}

function Card({ w }: { w: WinnerCard }) {
  const tr = useTr();
  const place = w.prize?.kind === "rank" && w.rank ? `${ordinal(w.rank)} place` : w.prize?.awardName ?? "Winner";
  return (
    <li className="flex flex-col overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
      <div className="relative aspect-[16/9] bg-gradient-to-br from-gold-400/20 via-ink-800 to-ink-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {w.video?.posterUrl && <img src={w.video.posterUrl} alt="" className="absolute inset-0 size-full object-cover opacity-80" />}
        <span className={clsx("absolute top-3 start-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold", w.rank === 1 ? "bg-gold-400 text-ink-950" : "bg-ink-950/80 text-gold-400 ring-1 ring-gold-500/40")}>
          <Trophy className="size-3.5" aria-hidden /><Tr>{place}</Tr>
        </span>
        {w.video && <Link href={`/v/${w.video.id}`} className="absolute inset-0" aria-label={tr(`Watch ${w.displayName}'s winning video`)} />}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-3">
          <Avatar name={w.displayName} size={36} />
          <div className="min-w-0">
            <p className="truncate font-semibold"><bdi>{w.displayName}</bdi></p>
            <p className="flex items-center gap-1 text-xs text-ink-400">
              <Tr>{w.location ? <><MapPin className="size-3" aria-hidden />{w.location.region ? `${w.location.region}, ` : ""}<CountryName code={w.location.countryCode} /></> : "Location private"}</Tr>
            </p>
          </div>
        </div>
        {w.prize && <p className="mt-3 text-sm text-ink-100"><bdi>{w.prize.title}</bdi> <span className="text-ink-400">· {formatMoney(w.prize.valueMinor, w.prize.currency)}</span></p>}
        <p className="mt-1 text-sm text-ink-400">
          <Link href={`/c/${w.competition.id}`} className="hover:underline"><bdi>{w.competition.title}</bdi></Link> · <Link href={`/b/${w.business.slug}`} className="inline-flex items-center gap-0.5 hover:underline"><bdi>{w.business.name}</bdi>{w.business.verified && <BadgeCheck className="size-3.5 fill-volt-400 text-ink-950" aria-label={tr("Verified business")} />}</Link>
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-4">
          <span className={clsx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1", TONE[labelTone(w.status)])}><Tr>{w.status}</Tr></span>
          <span className="text-xs text-ink-500"><LocalTime iso={w.publishedAt} style="date" /></span>
        </div>
      </div>
    </li>
  );
}

import clsx from "clsx";
import { BadgeCheck, CalendarClock, Radio, Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { LocalTime } from "@/components/ui/local-time";

export interface LiveCardData {
  id: string; title: string; status: string; scheduledAt: string; startedAt: string | null; ageRestricted: boolean; viewers?: number; peakViewers?: number;
  business: { name: string; slug: string; logoUrl: string | null; verified: boolean };
}

export function LiveCard({ e }: { e: LiveCardData }) {
  const live = e.status === "live";
  return (
    <Link href={`/live/${e.id}`} className={clsx("block rounded-3xl p-4 ring-1 transition hover:bg-white/[0.06]", live ? "bg-danger-500/10 ring-danger-500/30" : "bg-white/[0.03] ring-white/10")}>
      <div className="flex items-center gap-2 text-xs font-semibold">
        {live ? <span className="inline-flex items-center gap-1 rounded-full bg-danger-600 px-2 py-0.5 text-white"><Radio className="size-3" aria-hidden />LIVE</span>
          : e.status === "ended" ? <span className="text-ink-400">Ended · <LocalTime iso={e.scheduledAt} style="date" /></span>
            : <span className="inline-flex items-center gap-1 text-ink-300"><CalendarClock className="size-3.5" aria-hidden /><LocalTime iso={e.scheduledAt} /></span>}
        {e.ageRestricted && <span className="rounded-full bg-white/10 px-2 py-0.5 text-ink-200">18+</span>}
        {live && typeof e.viewers === "number" && <span className="ml-auto inline-flex items-center gap-1 text-ink-200"><Users className="size-3.5" aria-hidden />{e.viewers}</span>}
        {e.status === "ended" && e.peakViewers ? <span className="ml-auto text-ink-400">{e.peakViewers} peak viewers</span> : null}
      </div>
      <p className="mt-2 font-display text-lg font-semibold">{e.title}</p>
      <p className="mt-2 flex items-center gap-2 text-sm text-ink-300">
        <Avatar name={e.business.name} src={e.business.logoUrl} size={24} square />{e.business.name}
        {e.business.verified && <BadgeCheck className="size-4 fill-volt-400 text-ink-950" aria-label="Verified business" />}
      </p>
    </Link>
  );
}

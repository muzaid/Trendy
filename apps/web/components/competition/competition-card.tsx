import { formatMoney, getCountry } from "@vybe/domain";
import { Gift, Globe2, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { STATUS_LABEL, type CompetitionCard as Card } from "@/lib/competition-types";
import { Countdown } from "./countdown";
import { PlacesLeft } from "./places-left";
import { Tr } from "@/components/i18n/tr";
import { CountryList, CountryName } from "@/components/i18n/country";

export function CompetitionCard({ c }: { c: Card }) {
  const top = c.prizes.find((p) => p.kind === "rank" && p.rank === 1);
  const places = c.prizes.filter((p) => p.kind === "rank").length;
  return (
    <Link href={`/c/${c.id}`} className="group flex flex-col overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10 transition hover:bg-white/[0.06] hover:ring-white/20">
      <div className="relative h-36 overflow-hidden">
        {c.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.coverUrl} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        ) : (
          <div className="size-full bg-[radial-gradient(80%_120%_at_0%_0%,#f7c54866,transparent_60%),radial-gradient(70%_100%_at_100%_100%,#c8ff3c33,transparent_60%),linear-gradient(135deg,#212544,#0e1024)]" />
        )}
        <span className="absolute top-3 start-3 rounded-full bg-ink-950/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur"><Tr>{String(STATUS_LABEL[c.status] ?? "")}</Tr></span>
        {c.status === "active" && <span className="absolute top-3 end-3 rounded-full bg-volt-400 px-2.5 py-1 text-[11px] font-bold text-ink-950"><Tr>{"Ends in"}</Tr>{" "}<Countdown to={c.endAt} compact /></span>}
        {c.status === "scheduled" && <span className="absolute top-3 end-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-ink-950"><Tr>{"Opens in"}</Tr>{" "}<Countdown to={c.startAt} compact /></span>}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="flex items-center gap-2 text-xs text-ink-400"><Avatar name={c.business.name} src={c.business.logoUrl} size={20} square /><bdi>{c.business.name}</bdi><VerificationBadge status={c.business.verificationStatus} compact /></p>
        <h3 className="mt-2 font-display text-lg font-bold text-white"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></h3>
        {c.tagline && <p className="mt-1 line-clamp-2 text-sm text-ink-300"><bdi>{c.tagline}</bdi></p>}
        <div className="mt-4 space-y-2 text-sm">
          {top && (
            <p className="flex items-center gap-2 text-ink-100"><Trophy className="size-4 shrink-0 text-gold-400" aria-hidden /><span className="truncate"><span className="font-semibold"><Tr>{"1st:"}</Tr></span> <bdi><Tr>{String(top.title ?? "")}</Tr></bdi>{places > 1 && <>{" · "}<Tr>{`+${places - 1} more place${places > 2 ? "s" : ""}`}</Tr></>}</span></p>
          )}
          {c.reward && (
            <p className="flex items-center gap-2 text-ink-100"><Gift className="size-4 shrink-0 text-volt-400" aria-hidden /><span className="truncate"><span className="font-semibold"><Tr>{"Everyone eligible:"}</Tr></span> <bdi>{c.reward.title}</bdi></span></p>
          )}
        </div>
        <PlacesLeft places={c.places} status={c.status} className="mt-4" />
        <p className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-4 text-xs text-ink-400">
          <span className="flex items-center gap-1"><Users className="size-3.5" aria-hidden />{c.entries}{" "}<Tr>{"entr"}</Tr><Tr>{c.entries === 1 ? "y" : "ies"}</Tr></span>
          <span className="flex items-center gap-1"><Globe2 className="size-3.5" aria-hidden /><CountryList codes={c.countries} max={3} /></span>
          {top && <span><Tr>{"Top prize ≈"}</Tr>{" "}{formatMoney(top.valueMinor, c.currency)}</span>}
        </p>
      </div>
    </Link>
  );
}

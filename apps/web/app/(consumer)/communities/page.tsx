import { BadgeCheck, Search, UsersRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { getMe, serverApi } from "@/lib/server";
import type { CommunityCard } from "@/lib/x4-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Communities" };

export default async function CommunitiesPage({ searchParams }: { searchParams: Promise<{ q?: string; mine?: string }> }) {
  const tr = await getTr();
  if (!(await getFlags()).communities) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 60);
  const me = await getMe();
  const mine = !!me && sp.mine === "1";
  const { data } = await serverApi<{ data: CommunityCard[] }>(`/communities?${new URLSearchParams({ ...(q && { q }), ...(mine && { mine: "true" }) })}`);
  return (
    <div className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><UsersRound className="size-7 text-volt-400" aria-hidden /><Tr>{"Communities"}</Tr></h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Spaces run by businesses for their customers and fans. Each has its own rules and moderators; VYBE's community guidelines apply everywhere."}</Tr></p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <form action="/communities" role="search" className="relative min-w-64 flex-1">
          <label htmlFor="cq" className="sr-only"><Tr>{"Search communities"}</Tr></label>
          <Search className="pointer-events-none absolute top-1/2 start-4 size-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input id="cq" name="q" defaultValue={q} maxLength={60} placeholder={tr("Search communities or businesses")} className="h-11 w-full rounded-full bg-white/5 ps-11 pe-4 text-ink-100 ring-1 ring-white/15 placeholder:text-ink-400" />
        </form>
        {me && (
          <nav aria-label={tr("Filter")} className="flex gap-1">
            <Link href="/communities" aria-current={!mine ? "page" : undefined} className={!mine ? "rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-ink-950" : "rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink-300 hover:bg-white/10"}><Tr>{"All"}</Tr></Link>
            <Link href="/communities?mine=1" aria-current={mine ? "page" : undefined} className={mine ? "rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-ink-950" : "rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink-300 hover:bg-white/10"}><Tr>{"Joined"}</Tr></Link>
          </nav>
        )}
      </div>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<UsersRound className="size-6" aria-hidden />} title={tr(mine ? "You haven't joined any yet" : "No communities found")}><Tr>{"Businesses can start a community from VYBE Studio."}</Tr></EmptyState>
      ) : (
        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {data.map((c) => (
            <li key={c.id} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <p className="flex items-center gap-2 text-sm text-ink-300"><Avatar name={c.business.name} src={c.business.logoUrl} size={24} square /><bdi>{c.business.name}</bdi>{c.business.verified && <BadgeCheck className="size-4 text-info-500" aria-label={tr("Verified business")} />}</p>
              <Link href={`/communities/${c.slug}`} className="mt-2 block font-display text-xl font-semibold hover:underline"><bdi>{c.name}</bdi></Link>
              <p className="mt-1 line-clamp-2 text-sm text-ink-300"><bdi>{c.description}</bdi></p>
              <p className="mt-3 text-xs text-ink-400">{c.members}{" "}<Tr>{"member"}</Tr>{c.members === 1 ? "" : "s"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

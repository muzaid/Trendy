import clsx from "clsx";
import { Trophy, Crown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CompetitionCard } from "@/components/competition/competition-card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import type { CompetitionCard as Card } from "@/lib/competition-types";
import { redirect } from "next/navigation";
import { businessHome, getMe, serverApi } from "@/lib/server";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Competitions" };

const TABS = [
  { key: "active", label: "Open now" },
  { key: "upcoming", label: "Upcoming" },
  { key: "ended", label: "Ended" },
] as const;

export default async function CompetitionsHub({ searchParams }: { searchParams: Promise<{ status?: string; mine?: string }> }) {
  const tr = await getTr();
  const sp = await searchParams;
  const status = TABS.some((t) => t.key === sp.status) ? sp.status! : "active";
  const me = await getMe().catch(() => null);
  // Business accounts see their own competitions, in Studio.
  if (me?.accountType === "business") redirect(businessHome(me, "/competitions"));
  const eligibleOnly = sp.mine === "1" && !!me;
  const { data } = await serverApi<{ data: Card[] }>(`/competitions?status=${status}${eligibleOnly ? "&eligibleOnly=true" : ""}`);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-gold-400"><Trophy className="size-4" aria-hidden /><Tr>{"Competitions"}</Tr></p>
          <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl"><Tr>{"Compete. Win. Get rewarded either way."}</Tr></h1>
          <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Every competition shows its full rules, prizes and who's eligible before you enter. Many reward every eligible finisher — the cap is always shown up front."}</Tr></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/winners" variant="gold" size="sm" icon={<Trophy className="size-4" aria-hidden />}><Tr>{"Winners Center"}</Tr></ButtonLink>
          <ButtonLink href="/champions" variant="secondary" size="sm" icon={<Crown className="size-4" aria-hidden />}><Tr>{"Champions"}</Tr></ButtonLink>
          {me && <ButtonLink href="/me/entries" variant="secondary" size="sm"><Tr>{"My entries"}</Tr></ButtonLink>}
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2">
        <nav className="flex rounded-full bg-white/[0.04] p-1 ring-1 ring-white/10" aria-label={tr("Competition status")}>
          {TABS.map((t) => (
            <Link scroll={false} key={t.key} href={`/competitions?status=${t.key}${eligibleOnly ? "&mine=1" : ""}`} aria-current={status === t.key ? "page" : undefined}
              className={clsx("rounded-full px-4 py-1.5 text-sm font-semibold", status === t.key ? "bg-white text-ink-950" : "text-ink-200 hover:text-white")}><Tr>{String(t.label ?? "")}</Tr></Link>
          ))}
        </nav>
        {me && (
          <Link scroll={false} href={`/competitions?status=${status}${eligibleOnly ? "" : "&mine=1"}`} aria-pressed={eligibleOnly}
            className={clsx("rounded-full px-4 py-2 text-sm font-semibold ring-1", eligibleOnly ? "bg-volt-400 text-ink-950 ring-volt-400" : "text-ink-200 ring-white/10 hover:ring-white/25")}><Tr>{"Open in my country"}</Tr></Link>
        )}
      </div>

      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Trophy className="size-6" aria-hidden />} title={tr(status === "active" ? "No competitions open right now" : status === "upcoming" ? "Nothing scheduled yet" : "No finished competitions yet")}><Tr>{"Follow businesses you like to hear when they launch one."}</Tr></EmptyState>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.map((c) => <CompetitionCard key={c.id} c={c} />)}</div>
      )}
    </div>
  );
}

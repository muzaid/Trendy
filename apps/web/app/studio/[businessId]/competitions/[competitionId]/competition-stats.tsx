"use client";

import clsx from "clsx";
import { Bookmark, Download, Eye, Heart, MessageCircle, MousePointerClick, Share2, Users, Vote } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import { LineChart } from "@/components/charts/line-chart";
import { Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api";
import { compact } from "@/lib/format";
import { PLATFORMS } from "@/lib/share-platforms";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface StatEntry {
  entryId: string; status: string; submittedAt: string; videoId: string; caption: string; posterUrl: string | null;
  entrant: { handle: string; displayName: string; avatarUrl: string | null };
  views: number; likes: number; comments: number; shares: number; saves: number; visits: number; votes: number;
}
export interface CompetitionStatsData {
  totals: { entries: number; entrants: number; accepted: number; pending: number; rejected: number; views: number; likes: number; comments: number; shares: number; saves: number; visits: number; votes: number; voters: number; voidedVotes: number };
  /** Public vote or hybrid judging: vote counts are included (the team sees them; the public doesn't until results). */
  voting: boolean;
  votesPerDay: { day: string; count: number }[];
  entriesPerDay: { day: string; count: number }[];
  daily: { day: string; views: number; likes: number; shares: number }[];
  sharesByChannel: { channel: string; count: number }[];
  visitsByChannel: { channel: string; count: number }[];
  entries: StatEntry[];
}

type SortKey = "votes" | "views" | "likes" | "comments" | "shares" | "visits";
const VOTES_SORT: { key: SortKey; label: string } = { key: "votes", label: "Votes" };
const BASE_SORTS: { key: SortKey; label: string }[] = [
  { key: "views", label: "Views" }, { key: "likes", label: "Likes" }, { key: "comments", label: "Comments" }, { key: "shares", label: "Shares" }, { key: "visits", label: "Visits" },
];
const platformName = (id: string) => PLATFORMS.find((p) => p.id === id)?.name ?? (id === "story" ? "Story card" : id === "other" ? "Other" : id);

function csv(rows: StatEntry[], voting: boolean) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["Handle", "Name", "Status", "Submitted", ...(voting ? ["Votes"] : []), "Views", "Likes", "Comments", "Shares", "Saves", "Visits from shares", "Video"];
  const body = rows.map((r) => [`@${r.entrant.handle}`, r.entrant.displayName, r.status, r.submittedAt, ...(voting ? [r.votes] : []), r.views, r.likes, r.comments, r.shares, r.saves, r.visits, `${window.location.origin}/v/${r.videoId}`].map(esc).join(","));
  return [head.map(esc).join(","), ...body].join("\n");
}

/** Who took part and how their entries are doing: live counts from real views, likes, comments and shares. */
export function CompetitionStats({ competitionId, title }: { competitionId: string; title: string }) {
  const tr = useTr();
  const [s, setS] = useState<CompetitionStatsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("views");

  useEffect(() => {
    api<CompetitionStatsData>(`/competitions/${competitionId}/stats`).then((d) => { setS(d); if (d.voting) setSort("votes"); }).catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load the stats"));
  }, [competitionId]);

  const ranked = useMemo(() => (s ? [...s.entries].sort((a, b) => b[sort] - a[sort] || b.views - a.views) : []), [s, sort]);

  if (error) return <Panel title={tr("Performance")}><Alert kind="danger">{error}</Alert></Panel>;
  if (!s) return <Panel title={tr("Performance")}><div className="grid place-items-center py-10"><Spinner className="size-6 text-ink-400" /></div></Panel>;

  const t = s.totals;
  const voting = s.voting;
  const SORTS = voting ? [VOTES_SORT, ...BASE_SORTS] : BASE_SORTS;
  const tiles = [
    { icon: Users, label: "Participants", value: t.entrants, hint: `${t.entries} ${t.entries === 1 ? "entry" : "entries"}` },
    ...(s.voting ? [{ icon: Vote, label: "Votes", value: t.votes, hint: `${t.voters} ${t.voters === 1 ? "voter" : "voters"}${t.voidedVotes ? ` · ${t.voidedVotes} voided` : ""}` }] : []),
    { icon: Eye, label: "Views", value: t.views },
    { icon: Heart, label: "Likes", value: t.likes },
    { icon: MessageCircle, label: "Comments", value: t.comments },
    { icon: Share2, label: "Shares", value: t.shares },
    { icon: MousePointerClick, label: "Visits from shares", value: t.visits },
  ];

  function download() {
    const blob = new Blob([csv(ranked, voting)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${title.replace(/[^\w-]+/g, "-").toLowerCase()}-participants.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-6">
      <Panel title={tr("Performance")} action={<span className="text-xs text-ink-500"><Tr>{"Entries that are live or waiting for review · updates as people watch"}</Tr></span>}>
        {s.voting && <p className="mb-3 text-xs text-ink-500"><Tr>{"Only your team sees vote counts. Entrants and voters see them when results are announced. Votes VYBE voids for suspicious activity don't count."}</Tr></p>}
        <div className={clsx("grid grid-cols-2 gap-3", s.voting ? "sm:grid-cols-4 lg:grid-cols-7" : "sm:grid-cols-3 lg:grid-cols-6")} aria-label={tr("Competition totals")} role="group">
          {tiles.map((x) => (
            <div key={x.label} className="rounded-2xl bg-ink-50 p-4">
              <p className="flex items-center gap-1.5 text-xs text-ink-500"><x.icon className="size-3.5" aria-hidden /><Tr>{String(x.label ?? "")}</Tr></p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-ink-950">{compact(x.value)}</p>
              {x.hint && <p className="text-xs text-ink-500">{x.hint}</p>}
            </div>
          ))}
        </div>
        {s.daily.length > 1 && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold text-ink-900"><Tr>{"Views and likes per day"}</Tr></h3>
            <LineChart labels={s.daily.map((d) => d.day.slice(5))} ariaLabel="Views and likes on entries per day"
              series={[{ key: "views", label: "Views", color: "#2a78d6", values: s.daily.map((d) => d.views), primary: true }, { key: "likes", label: "Likes", color: "#d9862b", values: s.daily.map((d) => d.likes) }]} />
          </div>
        )}
        {s.voting && s.votesPerDay.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold text-ink-900"><Tr>{"Votes per day"}</Tr></h3>
            <BarList label={tr("Votes per day")} color="#7c3aed" items={s.votesPerDay.map((d) => ({ key: d.day, name: new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), value: d.count }))} />
          </div>
        )}
        {s.entriesPerDay.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold text-ink-900"><Tr>{"New entries per day"}</Tr></h3>
            <BarList label={tr("New entries per day")} items={s.entriesPerDay.map((d) => ({ key: d.day, name: new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), value: d.count }))} />
          </div>
        )}
      </Panel>

      <Panel title={tr("Participants")} action={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label={tr("Sort participants by")}>
            {SORTS.map((o) => (
              <button key={o.key} type="button" aria-pressed={sort === o.key} onClick={() => setSort(o.key)} className={clsx("rounded-full px-3 py-1 text-xs font-semibold", sort === o.key ? "bg-ink-900 text-white" : "text-ink-500 hover:bg-ink-50")}><Tr>{String(o.label ?? "")}</Tr></button>
            ))}
          </div>
          {ranked.length > 0 && <button type="button" onClick={download} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50"><Download className="size-3.5" aria-hidden /><Tr>{"CSV"}</Tr></button>}
        </div>
      }>
        {ranked.length === 0 ? <p className="text-sm text-ink-500"><Tr>{"Nobody has entered yet. Share the competition to get the first entries."}</Tr></p> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <caption className="sr-only"><Tr>{"Participants ranked by"}</Tr>{" "}{sort}</caption>
              <thead>
                <tr className="text-start text-xs text-ink-500">
                  <th scope="col" className="px-2 pb-2 text-start font-medium">#</th>
                  <th scope="col" className="px-2 pb-2 text-start font-medium"><Tr>{"Participant"}</Tr></th>
                  {SORTS.map((o) => <th key={o.key} scope="col" className={clsx("px-2 pb-2 text-end font-medium", sort === o.key && "text-ink-900")}><Tr>{String(o.label ?? "")}</Tr></th>)}
                  <th scope="col" className="px-2 pb-2 text-end font-medium"><Bookmark className="ms-auto size-3.5" aria-label={tr("Saves")} /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {ranked.map((r, i) => (
                  <tr key={r.entryId}>
                    <td className="px-2 py-2.5 text-ink-500 tabular-nums">{i + 1}</td>
                    <td className="px-2 py-2.5">
                      <Link href={`/v/${r.videoId}`} className="flex items-center gap-2.5 hover:underline">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {r.posterUrl ? <img src={r.posterUrl} alt="" className="h-12 w-7 rounded object-cover" /> : <Avatar name={r.entrant.displayName} src={r.entrant.avatarUrl} size={28} />}
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-ink-900">{r.entrant.displayName}</span>
                          <span className="block truncate text-xs text-ink-500">@{r.entrant.handle}</span>
                        </span>
                        {r.status !== "accepted" && <Badge tone="warning"><Tr>{"To review"}</Tr></Badge>}
                      </Link>
                    </td>
                    {SORTS.map((o) => <td key={o.key} className={clsx("px-2 py-2.5 text-end tabular-nums", sort === o.key ? "font-semibold text-ink-950" : "text-ink-700")}>{compact(r[o.key])}</td>)}
                    <td className="px-2 py-2.5 text-end text-ink-700 tabular-nums">{compact(r.saves)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {(s.sharesByChannel.length > 0 || s.visitsByChannel.length > 0) && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Panel title={tr("Where entries were shared")}>
            {s.sharesByChannel.length ? <BarList label={tr("Shares by platform")} items={s.sharesByChannel.map((x) => ({ key: x.channel, name: platformName(x.channel), value: x.count }))} /> : <p className="text-sm text-ink-500"><Tr>{"No shares yet."}</Tr></p>}
          </Panel>
          <Panel title={tr("Visits from shared links")}>
            {s.visitsByChannel.length ? <BarList label={tr("Visits by platform")} color="#d9862b" items={s.visitsByChannel.map((x) => ({ key: x.channel, name: platformName(x.channel), value: x.count }))} /> : <p className="text-sm text-ink-500"><Tr>{"Nobody has opened a shared link yet."}</Tr></p>}
          </Panel>
        </div>
      )}
    </div>
  );
}

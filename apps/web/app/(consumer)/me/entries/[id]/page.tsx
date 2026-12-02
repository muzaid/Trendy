import { ArrowLeft, Bookmark, Check, Eye, Heart, Lock, MessageCircle, MousePointerClick, Share2 } from "lucide-react";
import { ordinal } from "@vybe/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarList } from "@/components/charts/bar-list";
import { LineChart } from "@/components/charts/line-chart";
import { StoryCardButton } from "@/components/competition/entry-celebration";
import { Tr } from "@/components/i18n/tr";
import { ShareButton } from "@/components/share/share-button";
import { LocalTime } from "@/components/ui/local-time";
import { compact } from "@/lib/format";
import { getTr } from "@/lib/i18n/server";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import { PLATFORMS } from "@/lib/share-platforms";
import type { VideoDto } from "@/lib/types";

export const metadata: Metadata = { title: "My entry" };

interface EntryStats {
  entry: { id: string; status: string; submittedAt: string; reviewedAt: string | null; rejectionReason: string | null; rank: number | null };
  competition: { id: string; title: string; status: string; endAt: string | null; resultsBy: string | null; finalizedAt: string | null; judgingMethod: string; voting: boolean; business: { name: string; slug: string } };
  video: VideoDto | null;
  daily: { day: string; views: number; likes: number; comments: number; shares: number }[];
  sharesByChannel: { channel: string; count: number }[];
  visitsByChannel: { channel: string; count: number }[];
  votesHidden: boolean;
}

const platformName = (id: string) => PLATFORMS.find((p) => p.id === id)?.name ?? (id === "story" ? "Story card" : id === "other" ? "Other" : id);

/** One entry's performance: the numbers people care about, where its shares went, and what happens next. */
export default async function EntryStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const { id } = await params;
  await requireMe(`/me/entries/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let s: EntryStats;
  try {
    s = await serverApi<EntryStats>(`/me/entries/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const { entry, competition: c, video: v } = s;
  const counts = v?.counts ?? { views: 0, likes: 0, comments: 0, saves: 0, shares: 0 };
  const visits = s.visitsByChannel.reduce((n, x) => n + x.count, 0);
  const sharePath = entry.status === "accepted" ? `/c/${c.id}/e/${entry.id}` : v ? `/v/${v.id}` : `/c/${c.id}`;
  const tiles = [
    { icon: Eye, label: "Views", value: counts.views },
    { icon: Heart, label: "Likes", value: counts.likes },
    { icon: MessageCircle, label: "Comments", value: counts.comments },
    { icon: Bookmark, label: "Saves", value: counts.saves },
    { icon: Share2, label: "Shares", value: counts.shares },
    { icon: MousePointerClick, label: "Visits from your shares", value: visits },
  ];
  const accepted = entry.status === "accepted";
  const finished = c.status === "finalized";
  const steps = [
    { label: "Submitted", done: true, at: entry.submittedAt },
    { label: entry.status === "rejected" ? "Not accepted" : "Accepted", done: accepted || entry.status === "rejected", at: entry.reviewedAt },
    { label: c.voting ? "Voting" : "Judging", done: finished || ["judging", "submission_closed"].includes(c.status), at: c.endAt },
    { label: "Results", done: finished, at: c.finalizedAt ?? c.resultsBy },
  ];

  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <Link href="/me/entries" className="inline-flex items-center gap-1.5 text-sm text-ink-300 hover:text-white"><ArrowLeft className="size-4" aria-hidden /><Tr>{"My entries"}</Tr></Link>
      <div className="mt-4 flex flex-col gap-5 sm:flex-row">
        {v?.posterUrl && (
          <Link href={`/v/${v.id}`} className="block h-48 w-28 shrink-0 overflow-hidden rounded-2xl ring-1 ring-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={v.posterUrl} alt={tr("Watch your entry")} className="size-full object-cover" />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink-400"><bdi>{c.business.name}</bdi></p>
          <h1 className="font-display text-3xl font-bold"><Link href={`/c/${c.id}`} className="hover:underline"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></Link></h1>
          <ol className="mt-4 flex flex-wrap gap-2" aria-label={tr("Entry progress")}>
            {steps.map((st) => (
              <li key={st.label} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${st.done ? "bg-volt-400/15 text-volt-400" : "bg-white/5 text-ink-300"}`}>
                {st.done && <Check className="size-3.5" aria-hidden />}<Tr><Tr>{String(st.label ?? "")}</Tr></Tr>{st.at && <span className="font-normal text-ink-400"> · <LocalTime iso={st.at} style="date" /></span>}
              </li>
            ))}
          </ol>
          {entry.rejectionReason && <p className="mt-2 text-sm text-ink-300"><Tr>{"Reason:"}</Tr> {entry.rejectionReason}</p>}
          {entry.rank && <p className="mt-2 font-semibold text-gold-300"><Tr>{"Final position:"}</Tr> <Tr>{ordinal(entry.rank)}</Tr></p>}
        </div>
      </div>

      <section aria-label={tr("Your numbers")} className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
            <p className="flex items-center gap-1.5 text-xs text-ink-400"><t.icon className="size-3.5" aria-hidden /><Tr><Tr>{String(t.label ?? "")}</Tr></Tr></p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums">{compact(t.value)}</p>
          </div>
        ))}
      </section>

      {s.votesHidden && (
        <p className="mt-4 flex items-start gap-2 rounded-2xl bg-white/[0.03] p-4 text-sm text-ink-300 ring-1 ring-white/10">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /><span><Tr>{"Votes are counted in secret until results, so nobody can game the tally."}</Tr>{c.resultsBy && <> <Tr>{"Results by"}</Tr> <LocalTime iso={c.resultsBy} style="date" />.</>}</span>
        </p>
      )}

      {s.daily.length > 1 && (
        <section className="mt-8 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="trend">
          <h2 id="trend" className="mb-4 font-display text-lg font-semibold"><Tr>{"Day by day"}</Tr></h2>
          <LineChart labels={s.daily.map((d) => d.day.slice(5))} ariaLabel={tr("Views and likes per day")}
            series={[{ key: "views", label: tr("Views"), color: "#c8ff3c", values: s.daily.map((d) => d.views), primary: true }, { key: "likes", label: tr("Likes"), color: "#f7c548", values: s.daily.map((d) => d.likes) }]} />
        </section>
      )}

      <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="shared">
          <h2 id="shared" className="mb-4 font-display text-lg font-semibold"><Tr>{"Where it was shared"}</Tr></h2>
          {s.sharesByChannel.length ? <BarList label={tr("Shares by platform")} items={s.sharesByChannel.map((x) => ({ key: x.channel, name: tr(platformName(x.channel)), value: x.count }))} color="#c8ff3c" />
            : <p className="text-sm text-ink-400"><Tr>{"No shares yet. Share it below and you'll see where it went."}</Tr></p>}
        </section>
        <section className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="visits">
          <h2 id="visits" className="mb-4 font-display text-lg font-semibold"><Tr>{"Who came from your shares"}</Tr></h2>
          {s.visitsByChannel.length ? <BarList label={tr("Visits by platform")} items={s.visitsByChannel.map((x) => ({ key: x.channel, name: tr(platformName(x.channel)), value: x.count }))} color="#f7c548" />
            : <p className="text-sm text-ink-400"><Tr>{"When people open your shared links, you'll see which apps they came from."}</Tr></p>}
        </section>
      </div>

      {v && v.visibility === "public" && !["rejected", "withdrawn"].includes(entry.status) && (
        <section className="mt-8 rounded-3xl bg-volt-400/10 p-5 ring-1 ring-volt-400/30" aria-labelledby="boost">
          <h2 id="boost" className="font-display text-lg font-semibold"><Tr>{c.voting && c.status === "active" ? "Get more votes" : "Get more views"}</Tr></h2>
          <p className="mt-1 text-sm text-ink-300"><Tr>{"Share it again: a new app or a Story reaches people who haven't seen it yet."}</Tr></p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ShareButton variant="primary" size="lg" className="w-full" label={tr("Share your entry")} path={sharePath} title={c.title}
              text={c.voting ? `${tr("I entered")} ${c.title} ${tr("on VYBE. Tap to vote for my entry!")}` : `${tr("I entered")} ${c.title} ${tr("on VYBE. Watch my entry!")}`}
              image={v.posterUrl} videoId={v.id} />
            <StoryCardButton entry={{ entryId: entry.id, status: entry.status, videoId: v.id, posterUrl: v.posterUrl, competition: { id: c.id, title: c.title, business: c.business.name, voting: c.voting } }} />
          </div>
        </section>
      )}
    </div>
  );
}

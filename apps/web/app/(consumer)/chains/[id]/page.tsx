import { CornerDownRight, Info, Link2, Trophy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { LocalTime } from "@/components/ui/local-time";
import { VideoTile } from "@/components/video/video-tile";
import { getFlags } from "@/lib/i18n/server";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import type { ChainDetail } from "@/lib/x4-types";
import { ChainActions } from "./chain-actions";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Challenge chain" };

export default async function ChainPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await getFlags()).challenge_chains || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let d: ChainDetail;
  try {
    d = await serverApi<ChainDetail>(`/chains/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const me = await getMe();
  const mine = me ? (await serverApi<{ data: (VideoDto & { moderationStatus: string })[] }>("/me/videos")).data
    .filter((v) => v.moderationStatus === "approved" && v.status === "published" && v.visibility === "public" && v.id !== d.root.id && !d.responses.some((r) => r.videoId === v.id)) : [];
  const authorOf = new Map<string, string>([[d.root.id, d.chain.creator?.displayName ?? "the starter"], ...d.responses.map((r) => [r.videoId, r.author.displayName] as [string, string])]);
  const c = d.chain;

  return (
    <div className="mx-auto max-w-5xl px-5 py-10">
      <Link href="/chains" className="text-sm text-ink-400 hover:text-white"><Tr>{"← Challenge Chains"}</Tr></Link>
      <div className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-[240px_1fr]">
        <VideoTile video={d.root} showAuthor={false} />
        <div>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-volt-400/10 px-3 py-1 text-xs font-bold text-volt-400 ring-1 ring-volt-400/30"><Link2 className="size-3.5" aria-hidden /><Tr>{"Challenge chain"}</Tr><Tr>{c.status === "closed" ? " · closed" : ""}</Tr></p>
          <h1 className="mt-3 font-display text-3xl font-bold"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></h1>
          {c.creator && <p className="mt-2 flex items-center gap-2 text-sm text-ink-300"><Avatar name={c.creator.displayName} src={c.creator.avatarUrl} size={24} /><Tr>{"Started by"}</Tr>{" "}<bdi>{c.creator.displayName}</bdi> · <LocalTime iso={c.createdAt} style="relative" /></p>}
          {c.description && <p className="mt-4 whitespace-pre-line text-ink-200"><bdi>{c.description}</bdi></p>}
          <p className="mt-4 text-sm text-ink-300">{c.responses}{" "}<Tr>{"answer"}</Tr>{c.responses === 1 ? "" : "s"}{" "}<Tr>{"from"}</Tr>{" "}{c.participants} <Tr>{c.participants === 1 ? "person" : "people"}</Tr></p>
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-white/[0.04] p-3 text-sm text-ink-300 ring-1 ring-white/10">
            {c.competition ? <Trophy className="mt-0.5 size-4 shrink-0 text-gold-400" aria-hidden /> : <Info className="mt-0.5 size-4 shrink-0 text-ink-400" aria-hidden />}
            <span>{c.prizeNote}{c.competition && <> <Link href={`/c/${c.competition.id}`} className="font-semibold underline"><Tr>{"See the competition"}</Tr></Link></>}</span>
          </p>
          <ChainActions detail={d} myVideos={mine} signedIn={!!me} />
        </div>
      </div>

      <section aria-labelledby="answers" className="mt-12">
        <h2 id="answers" className="font-display text-2xl font-bold"><Tr>{"Answers"}</Tr></h2>
        {d.responses.length === 0 ? <p className="mt-3 text-ink-300"><Tr>{"No answers yet. Be the first."}</Tr></p> : (
          <ol className="mt-4 space-y-3">
            {d.responses.map((r) => (
              <li key={r.videoId} className="flex gap-4 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10" style={{ marginInlineStart: `${Math.min(r.depth - 1, 4) * 1.5}rem` }}>
                <div className="w-24 shrink-0">{r.video ? <VideoTile video={r.video} showAuthor={false} /> : <div className="grid aspect-[9/16] place-items-center rounded-xl bg-ink-800 text-xs text-ink-400"><Tr>{"Unavailable"}</Tr></div>}</div>
                <div className="min-w-0 text-sm">
                  <p className="flex items-center gap-2 font-semibold"><Avatar name={r.author.displayName} src={r.author.avatarUrl} size={22} /><bdi>{r.author.displayName}</bdi></p>
                  <p className="mt-1 flex items-center gap-1 text-ink-400"><CornerDownRight className="size-3.5" aria-hidden /><Tr>{"Answering"}</Tr>{" "}<Tr>{authorOf.get(r.parentVideoId) ?? "an earlier video"}</Tr>{" "}<Tr>{"· level"}</Tr>{" "}{r.depth}</p>
                  <p className="mt-1 text-ink-400"><LocalTime iso={r.at} style="relative" /></p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

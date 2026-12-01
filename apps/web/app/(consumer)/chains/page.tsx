import { CHAIN_INVITE_LABELS } from "@vybe/domain";
import { Link2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/feedback";
import { VideoTile } from "@/components/video/video-tile";
import { getFlags } from "@/lib/i18n/server";
import { getMe, serverApi } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import type { ChainCard, ChainInvitation } from "@/lib/x4-types";
import { ChainInvites, StartChain } from "./chain-forms";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Challenge Chains" };

export default async function ChainsPage({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const tr = await getTr();
  if (!(await getFlags()).challenge_chains) notFound();
  const sort = (await searchParams).sort === "new" ? "new" : "popular";
  const me = await getMe();
  const [chains, mine, invites] = await Promise.all([
    serverApi<{ data: ChainCard[] }>(`/chains?sort=${sort}`),
    me ? serverApi<{ data: (VideoDto & { moderationStatus: string })[] }>("/me/videos") : Promise.resolve({ data: [] }),
    me ? serverApi<{ data: ChainInvitation[]; setting: keyof typeof CHAIN_INVITE_LABELS }>("/me/chain-invitations") : Promise.resolve(null),
  ]);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Link2 className="size-7 text-volt-400" aria-hidden /><Tr>{"Challenge Chains"}</Tr></h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Start a challenge with one of your videos; others answer with their own, and each answer can be answered too. Joining a chain never enters you into a competition by itself."}</Tr></p>

      {me && invites && <ChainInvites invites={invites.data} setting={invites.setting} />}
      {me && <StartChain videos={mine.data.filter((v) => v.moderationStatus === "approved" && v.status === "published" && v.visibility === "public")} />}

      <nav aria-label={tr("Sort chains")} className="mt-8 flex gap-1">
        {(["popular", "new"] as const).map((k) => (
          <Link scroll={false} key={k} href={`/chains?sort=${k}`} aria-current={sort === k ? "page" : undefined} className={sort === k ? "rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-ink-950" : "rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink-300 hover:bg-white/10"}><Tr>{k === "popular" ? "Most answered" : "Newest"}</Tr></Link>
        ))}
      </nav>
      {chains.data.length === 0 ? (
        <EmptyState tone="dark" className="mt-6" icon={<Link2 className="size-6" aria-hidden />} title={tr("No chains yet")}><Tr>{"Start the first one with a video of yours."}</Tr></EmptyState>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {chains.data.map((c) => (
            <li key={c.id}>
              <VideoTile video={c.root} showAuthor={false} />
              <Link href={`/chains/${c.id}`} className="mt-2 block font-semibold hover:underline"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></Link>
              <p className="text-xs text-ink-400"><Tr>{"by"}</Tr>{" "}<bdi>{c.creator.displayName}</bdi> · {c.responses}{" "}<Tr>{"answer"}</Tr>{c.responses === 1 ? "" : "s"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

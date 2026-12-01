import { BadgeCheck, ScrollText, UsersRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { getFlags } from "@/lib/i18n/server";
import { serverApi, ServerApiError } from "@/lib/server";
import type { CommunityDetail, CommunityPost } from "@/lib/x4-types";
import { CommunityBoard } from "./board";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  try {
    const d = await serverApi<CommunityDetail>(`/communities/${encodeURIComponent((await params).slug)}`);
    return { title: d.community.name, description: d.community.description };
  } catch { return { title: "Community" }; }
}

export default async function CommunityPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ post?: string }> }) {
  const tr = await getTr();
  if (!(await getFlags()).communities) notFound();
  const { slug } = await params;
  const { post } = await searchParams;
  let d: CommunityDetail;
  try {
    d = await serverApi<CommunityDetail>(`/communities/${encodeURIComponent(slug)}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const postId = post && /^[0-9a-f-]{36}$/i.test(post) ? post : undefined;
  const posts = await serverApi<{ data: CommunityPost[]; nextBefore: string | null }>(`/communities/${d.community.id}/posts${postId ? `?postId=${postId}` : ""}`);
  return (
    <div className="mx-auto grid grid-cols-1 max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        <Link href={`/b/${d.business.slug}`} className="flex items-center gap-2 text-sm text-ink-300 hover:text-white"><Avatar name={d.business.name} src={d.business.logoUrl} size={26} square /><bdi>{d.business.name}</bdi>{d.business.verified && <BadgeCheck className="size-4 text-info-500" aria-label={tr("Verified business")} />}</Link>
        <h1 className="mt-3 font-display text-3xl font-bold"><bdi>{d.community.name}</bdi></h1>
        <p className="mt-2 text-ink-300"><bdi>{d.community.description}</bdi></p>
        <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-400"><UsersRound className="size-4" aria-hidden />{d.community.members}{" "}<Tr>{"member"}</Tr>{d.community.members === 1 ? "" : "s"}<Tr>{d.community.status === "archived" ? " · archived (read-only)" : ""}</Tr></p>
        {postId && <p className="mt-4 text-sm"><Link href={`/communities/${d.community.slug}`} className="text-ink-300 underline"><Tr>{"← All posts"}</Tr></Link></p>}
        <CommunityBoard detail={d} initial={posts.data} nextBefore={postId ? null : posts.nextBefore} />
      </div>
      <aside>
        <section aria-labelledby="rules" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 lg:sticky lg:top-24">
          <h2 id="rules" className="flex items-center gap-2 font-display text-lg font-semibold"><ScrollText className="size-5 text-volt-400" aria-hidden /><Tr>{"Community rules"}</Tr></h2>
          <p className="mt-3 whitespace-pre-line text-sm text-ink-300">{d.community.rules}</p>
          <p className="mt-4 text-xs text-ink-400"><Tr>{"Plus VYBE's community guidelines. New members can post links after"}</Tr>{" "}{d.limits.linkFreeHours}{" "}<Tr>{"hours; up to"}</Tr>{" "}{d.limits.postsPer10Min}{" "}<Tr>{"new posts every 10 minutes."}</Tr></p>
          <Link href={`/support?new=other&community=${d.community.id}&title=${encodeURIComponent(d.community.name)}`} className="mt-3 inline-block text-xs text-ink-400 underline hover:text-white"><Tr>{"Contact VYBE about this community"}</Tr></Link>
        </section>
      </aside>
    </div>
  );
}

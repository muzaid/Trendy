import { Music2, Plus } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { VideoTile } from "@/components/video/video-tile";
import { compact } from "@/lib/format";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import { shareMeta } from "@/lib/share-meta";
import type { VideoDto } from "@/lib/types";
import { ShareButton } from "@/components/share/share-button";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

interface SoundPage { sound: { videoId: string; by: string; title: string; uses: number; original: VideoDto }; videos: VideoDto[] }

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await serverApi<SoundPage>(`/sounds/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { sound } = await load((await params).id);
  return shareMeta(`${sound.title} · ${sound.by}`, `${compact(sound.uses)} videos use this sound on VYBE. Make yours.`);
}

/** A sound and the videos made with it, with "Use this sound". */
export default async function SoundPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const { id } = await params;
  const [{ sound, videos }, me] = await Promise.all([load(id), getMe().catch(() => null)]);
  const use = `/create?sound=${sound.videoId}`;
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <div className="relative size-[8rem] shrink-0 overflow-hidden rounded-3xl bg-ink-900 ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {sound.original.posterUrl && <img src={sound.original.posterUrl} alt="" className="size-full object-cover opacity-70" />}
          <span className="absolute inset-0 grid place-items-center"><span className="grid size-12 place-items-center rounded-full bg-volt-400 text-ink-950"><Music2 className="size-6" aria-hidden /></span></span>
        </div>
        <div className="flex-1">
          <h1 className="font-display text-3xl font-bold"><bdi>{sound.title}</bdi></h1>
          <p className="mt-1 text-lg text-ink-300">{sound.by}</p>
          <p className="mt-1 text-sm text-ink-400"><Tr>{sound.uses === 0 ? "No one has used this sound yet. Be the first." : `${compact(sound.uses)} video${sound.uses === 1 ? "" : "s"} made with this sound`}</Tr></p>
        </div>
        <ButtonLink href={me ? use : `/signup?next=${encodeURIComponent(use)}`} size="lg" icon={<Plus className="size-5" aria-hidden />}><Tr>{"Use this sound"}</Tr></ButtonLink>
        <ShareButton path={`/sounds/${sound.videoId}`} title={`${sound.title} · ${sound.by}`} text={`${sound.title} · ${sound.by}`} image={sound.original.posterUrl} size="lg" label={tr("Share")} />
      </div>
      <h2 className="mt-10 mb-4 font-display text-xl font-semibold"><Tr>{"Videos with this sound"}</Tr></h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{videos.map((v) => <VideoTile key={v.id} video={v} />)}</div>
    </div>
  );
}

import { compact } from "@/lib/format";
import { OG_CONTENT_TYPE, OG_SIZE, publicApi, renderCard } from "@/lib/og";
import type { VideoDto } from "@/lib/types";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A sound on VYBE";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await publicApi<{ sound: { by: string; title: string; uses: number; original: VideoDto } }>(`/sounds/${id}`) : null;
  if (!r) return renderCard({ eyebrow: "VYBE", title: "Watch. Join a challenge. Win real prizes." });
  const s = r.sound;
  return renderCard({
    eyebrow: `♪ ${s.title}`,
    title: s.by,
    subtitle: s.uses ? `${compact(s.uses)} video${s.uses === 1 ? "" : "s"} made with this sound` : "Be the first to use this sound",
    badges: ["Use this sound"],
    image: { url: s.original.posterUrl, shape: "portrait" },
  });
}

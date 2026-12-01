import { compact } from "@/lib/format";
import { OG_CONTENT_TYPE, OG_SIZE, publicApi, renderCard } from "@/lib/og";
import type { VideoDto } from "@/lib/types";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A video on VYBE";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await publicApi<{ video: VideoDto }>(`/videos/${id}`) : null;
  if (!r) return renderCard({ eyebrow: "VYBE", title: "Watch short videos. Win real prizes." });
  const v = r.video;
  const badges = v.competition
    ? [v.competition.votingOpen ? "Vote for this entry" : `Entry: ${v.competition.title}`, `${compact(v.counts.likes)} likes`]
    : [v.products.length ? "Shop this video" : "Watch on VYBE", `${compact(v.counts.likes)} likes`];
  return renderCard({
    eyebrow: v.business?.name ?? `@${v.creator.handle}`,
    title: v.caption.replace(/#\w+/g, "").trim() || "Watch this video",
    subtitle: v.competition ? `In ${v.competition.title} by ${v.competition.business.name}` : null,
    badges,
    image: { url: v.posterUrl, shape: "portrait" },
  });
}

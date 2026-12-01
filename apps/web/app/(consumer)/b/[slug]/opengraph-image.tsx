import { compact } from "@/lib/format";
import { OG_CONTENT_TYPE, OG_SIZE, publicApi, renderCard } from "@/lib/og";
import type { PublicBusiness } from "@/lib/types";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A business on VYBE";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await publicApi<{ business: PublicBusiness }>(`/businesses/${encodeURIComponent(slug)}`);
  if (!r) return renderCard({ eyebrow: "VYBE", title: "Videos, shops and challenges from real businesses." });
  const b = r.business;
  return renderCard({
    eyebrow: b.category?.name ?? "On VYBE",
    title: b.name,
    subtitle: b.tagline,
    badges: [`${compact(b.stats.followers)} followers`, `${compact(b.stats.videos)} videos`],
    image: { url: b.coverUrl, shape: "wide" },
  });
}

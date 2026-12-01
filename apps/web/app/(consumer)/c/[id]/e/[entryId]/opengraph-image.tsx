import { formatMoney } from "@vybe/domain";
import type { PublicEntry } from "@/lib/entry-types";
import { OG_CONTENT_TYPE, OG_SIZE, publicApi, renderCard } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A competition entry on VYBE";

export default async function Image({ params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params;
  const ok = /^[0-9a-f-]{36}$/i.test(id) && /^[0-9a-f-]{36}$/i.test(entryId);
  const r = ok ? await publicApi<PublicEntry>(`/competitions/${id}/entries/${entryId}/public`) : null;
  if (!r) return renderCard({ eyebrow: "VYBE", title: "Join a challenge. Win real prizes." });
  const { video: v, competition: c } = r;
  const top = c.prizes.filter((p) => p.kind === "rank").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
  return renderCard({
    eyebrow: c.votingOpen ? `Vote for ${v.creator.displayName}` : `${v.creator.displayName}'s entry`,
    title: c.title,
    subtitle: `A challenge by ${c.business.name}`,
    badges: [c.votingOpen ? "Tap to vote" : "Watch the entry", ...(top?.valueMinor ? [`Top prize ${formatMoney(top.valueMinor, c.currency)}`] : [])],
    image: { url: v.posterUrl, shape: "portrait" },
  });
}

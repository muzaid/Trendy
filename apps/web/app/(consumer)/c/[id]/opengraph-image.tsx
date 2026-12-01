import { formatMoney } from "@vybe/domain";
import type { CompetitionDetail } from "@/lib/competition-types";
import { OG_CONTENT_TYPE, OG_SIZE, publicApi, renderCard } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A competition on VYBE";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await publicApi<CompetitionDetail>(`/competitions/${id}`) : null;
  if (!r) return renderCard({ eyebrow: "VYBE", title: "Join a challenge. Win real prizes." });
  const c = r.competition;
  const top = c.prizes.filter((p) => p.kind === "rank").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
  const badges = [
    top ? `Win ${top.valueMinor ? formatMoney(top.valueMinor, c.currency) : top.title}` : "Join the challenge",
    ...(c.reward ? ["Reward for every eligible entry"] : []),
    ...(c.status === "active" ? ["Open now"] : []),
  ];
  return renderCard({ eyebrow: `${c.business.name} · Challenge`, title: c.title, subtitle: c.tagline, badges, image: { url: c.coverUrl, shape: "wide" } });
}

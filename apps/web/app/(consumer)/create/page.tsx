import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMe, serverApi } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import { formatMoney, VOTE_METHODS, type JudgingMethod } from "@vybe/domain";
import type { CompetitionDetail } from "@/lib/competition-types";
import { getFormatLocale } from "@/lib/i18n/server";
import type { EntryChallenge } from "./challenge";
import { Uploader } from "./uploader";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ business?: string; competition?: string; sound?: string }> }) {
  const me = await requireMe("/create");
  const { business, competition: competitionId, sound: soundId } = await searchParams;
  // Business accounts post as their business and don't enter competitions.
  if (me.accountType === "business" && competitionId) redirect(`/c/${encodeURIComponent(competitionId)}`);
  if (me.accountType === "business" && !business) redirect(me.memberships.length === 1 ? `/create?business=${me.memberships[0]!.business.id}` : "/studio");
  // "Use this sound": the original video's audio, credited on the new video.
  const soundVideo = soundId && /^[0-9a-f-]{36}$/i.test(soundId)
    ? await serverApi<{ sound: { videoId: string; by: string; original: VideoDto } }>(`/sounds/${soundId}`).then((r) => r.sound).catch(() => null)
    : null;
  const sound = soundVideo ? { videoId: soundVideo.videoId, by: soundVideo.by, url: soundVideo.original.playbackUrl } : null;
  // Entering a challenge: everything needed to post and enter in one step (rules, eligibility, prizes).
  const detail = competitionId && /^[0-9a-f-]{36}$/i.test(competitionId)
    ? await serverApi<CompetitionDetail>(`/competitions/${competitionId}`).catch(() => null)
    : null;
  const loc = await getFormatLocale();
  const c = detail?.competition;
  const top = c?.prizes.filter((p) => p.kind === "rank").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
  const competition: EntryChallenge | null = c && c.status === "active" ? {
    id: c.id, title: c.title, business: c.business.name, hashtag: c.entryRules.requiredHashtag, endAt: c.endAt,
    topPrize: top ? (top.valueMinor ? formatMoney(top.valueMinor, c.currency, loc) : top.title) : null,
    reward: c.reward?.title ?? null, instructions: c.entryRules.instructions,
    minSec: c.entryRules.minDurationSec, maxSec: c.entryRules.maxDurationSec, requireProduct: c.entryRules.requireProductTag,
    products: c.products.map((p) => ({ id: p.id, title: p.title })),
    voting: VOTE_METHODS.includes(c.judgingMethod as JudgingMethod), objective: c.judgingMethod === "objective",
    eligible: detail!.viewer?.eligibility.eligible ?? true, reasons: detail!.viewer?.eligibility.reasons.map((r) => r.message) ?? [],
  } : null;
  const identities = [
    { id: null as string | null, name: me.profile.displayName, sub: `@${me.profile.handle} · personal`, logoUrl: me.profile.avatarUrl },
    ...me.memberships
      .filter((m) => m.permissions.includes("content.publish") && m.business.status === "active")
      .map((m) => ({ id: m.business.id as string | null, name: m.business.name, sub: "Business", logoUrl: m.business.logoUrl })),
  ];
  const initial = identities.find((i) => i.id === business)?.id ?? null;
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Create a video"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Record up to 60 seconds, or upload MP4, WebM or MOV (up to 100 MB, 3 minutes). Vertical 9:16 looks best."}</Tr></p>
      <Uploader identities={competition ? identities.slice(0, 1) : identities} initialIdentity={competition ? null : initial} competition={competition} sound={sound} />
    </div>
  );
}

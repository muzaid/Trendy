import type { Metadata } from "next";
import { requireMe, serverApi } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import { Uploader } from "./uploader";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ business?: string; competition?: string; sound?: string }> }) {
  const me = await requireMe("/create");
  const { business, competition: competitionId, sound: soundId } = await searchParams;
  // "Use this sound": the original video's audio, credited on the new video.
  const soundVideo = soundId && /^[0-9a-f-]{36}$/i.test(soundId)
    ? await serverApi<{ sound: { videoId: string; by: string; original: VideoDto } }>(`/sounds/${soundId}`).then((r) => r.sound).catch(() => null)
    : null;
  const sound = soundVideo ? { videoId: soundVideo.videoId, by: soundVideo.by, url: soundVideo.original.playbackUrl } : null;
  const competition = competitionId && /^[0-9a-f-]{36}$/i.test(competitionId)
    ? await serverApi<{ competition: { id: string; title: string; status: string; entryRules: { requiredHashtag: string | null } } }>(`/competitions/${competitionId}`).then((r) => r.competition).catch(() => null)
    : null;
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
      <Uploader identities={competition ? identities.slice(0, 1) : identities} initialIdentity={competition ? null : initial} competition={competition && competition.status === "active" ? { id: competition.id, title: competition.title, hashtag: competition.entryRules.requiredHashtag } : null} sound={sound} />
    </div>
  );
}

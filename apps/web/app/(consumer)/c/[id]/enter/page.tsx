import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { CompetitionDetail } from "@/lib/competition-types";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import { EntryForm } from "./entry-form";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Enter competition" };

export default async function EnterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ video?: string }> }) {
  const { id } = await params;
  const { video } = await searchParams;
  await requireMe(`/c/${id}/enter`);
  let detail: CompetitionDetail;
  try {
    detail = await serverApi<CompetitionDetail>(`/competitions/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  if (detail.competition.status !== "active") redirect(`/c/${id}`);
  const { data: mine } = await serverApi<{ data: (VideoDto & { moderationStatus: string; createdAt?: string })[] }>("/me/videos");
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <p className="text-sm font-semibold text-gold-400"><Tr>{"Entering"}</Tr></p>
      <h1 className="mt-1 font-display text-3xl font-bold"><bdi>{detail.competition.title}</bdi></h1>
      <EntryForm detail={detail} videos={mine} preselect={video ?? null} />
    </div>
  );
}

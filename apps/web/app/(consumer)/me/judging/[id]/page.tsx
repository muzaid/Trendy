import { notFound } from "next/navigation";
import type { ReviewList } from "@/lib/competition-types";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import { PanelJudging } from "./panel-judging";

export const metadata = { title: "Score entries" };

export default async function PanelJudgingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireMe(`/me/judging/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data } = await serverApi<{ data: { competition: { id: string; title: string; status: string }; status: string; hasConflict: boolean | null; conflictEntryIds: string[]; conflictNote: string | null }[] }>("/me/judging");
  const mine = data.find((r) => r.competition.id === id && r.status === "active");
  if (!mine) notFound();
  let list: ReviewList;
  try {
    list = await serverApi<ReviewList>(`/competitions/${id}/review-entries?status=accepted`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  return <PanelJudging competition={mine.competition} declaration={{ hasConflict: mine.hasConflict, entryIds: mine.conflictEntryIds, note: mine.conflictNote ?? "" }} list={list} />;
}

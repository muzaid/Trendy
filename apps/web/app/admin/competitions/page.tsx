import { staffApi } from "@/lib/server";
import { ReviewQueue, type QueueItem } from "./queue";

export const metadata = { title: "Competition review" };

export default async function AdminCompetitions() {
  const res = await staffApi<{ data: QueueItem[] }>("/admin/competitions?status=review_pending");
  if (!res) return null;
  const { data } = res;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Competition review</h1>
      <p className="mt-2 max-w-3xl text-ink-500">Competitions with medium- or high-value prizes wait here until their prize evidence is checked. Approve only when the evidence clearly shows the sponsor holds or has funded each prize.</p>
      <ReviewQueue items={data} />
    </>
  );
}

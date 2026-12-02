import { staffApi } from "@/lib/server";
import { LiveLimits } from "./live-limits";
import { ReviewQueue, type QueueItem } from "./queue";

export const metadata = { title: "Competition review" };

export default async function AdminCompetitions() {
  const [res, live] = await Promise.all([
    staffApi<{ data: QueueItem[] }>("/admin/competitions?status=review_pending"),
    staffApi<{ data: QueueItem[] }>("/admin/competitions?status=live"),
  ]);
  if (!res) return null;
  const { data } = res;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Competition review</h1>
      <p className="mt-2 max-w-3xl text-ink-500">Competitions with medium- or high-value prizes wait here until their prize evidence is checked. Approve only when the evidence clearly shows the sponsor holds or has funded each prize.</p>
      <ReviewQueue items={data} />
      <h2 className="mt-12 font-display text-2xl font-bold text-ink-950">Live competitions</h2>
      <p className="mt-2 max-w-3xl text-ink-500">Participant limits for scheduled and open competitions. A limit can&apos;t go below the people already taking part; every change is audited and published as a new rules version.</p>
      <LiveLimits items={live?.data ?? []} />
    </>
  );
}

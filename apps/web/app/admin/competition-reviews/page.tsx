import { staffApi } from "@/lib/server";
import { ReviewQueues, type AppealItem, type VoteReviewItem } from "./queues";

export const metadata = { title: "Competition reviews" };

export default async function CompetitionReviewsPage() {
  const [votes, appeals] = await Promise.all([
    staffApi<{ data: VoteReviewItem[] }>("/admin/vote-reviews"),
    staffApi<{ data: AppealItem[] }>("/admin/disqualification-appeals"),
  ]);
  if (!votes || !appeals) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Competition reviews</h1>
      <p className="mt-2 max-w-3xl text-ink-600">
        Public voting that our integrity checks flagged, and entrants&apos; appeals against a business&apos;s disqualification. Results can&apos;t be finalised until these are decided. Every decision is audited and the people involved are told the outcome.
      </p>
      <ReviewQueues votes={votes.data} appeals={appeals.data} />
    </>
  );
}

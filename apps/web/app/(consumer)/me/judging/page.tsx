import { Gavel } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL } from "@/lib/competition-types";
import { requireMe, serverApi } from "@/lib/server";
import type { CompetitionStatus } from "@vybe/domain";
import { InvitationActions } from "./invitation-actions";

export const metadata = { title: "Judging" };

interface Row {
  competition: { id: string; title: string; status: CompetitionStatus; judgingMethod: string; resultsBy: string | null };
  status: "invited" | "active"; conflictsDeclared: boolean;
}

export default async function JudgingPage() {
  await requireMe("/me/judging");
  const { data } = await serverApi<{ data: Row[] }>("/me/judging");
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Gavel className="size-7 text-volt-400" aria-hidden />Judging</h1>
      <p className="mt-2 text-ink-300">Competitions where a business invited you to its expert panel. Declare any conflicts of interest before you score.</p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Gavel className="size-6" aria-hidden />} title="No judging invitations">When a business invites you to judge, it shows up here.</EmptyState>
      ) : (
        <ul className="mt-8 space-y-3">
          {data.map((r) => (
            <li key={r.competition.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-semibold">{r.competition.title}</p>
                <p className="text-sm text-ink-400">{STATUS_LABEL[r.competition.status]}{r.status === "active" ? (r.conflictsDeclared ? " · conflicts declared" : " · declare conflicts before scoring") : ""}</p>
              </div>
              {r.status === "invited" ? <InvitationActions competitionId={r.competition.id} /> : (
                <>
                  <Badge tone="success">On the panel</Badge>
                  <ButtonLink href={`/me/judging/${r.competition.id}`} size="sm">{r.competition.status === "judging" ? "Score entries" : "Open"}</ButtonLink>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

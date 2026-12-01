import { Gavel } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL } from "@/lib/competition-types";
import { requireMe, serverApi } from "@/lib/server";
import type { CompetitionStatus } from "@vybe/domain";
import { InvitationActions } from "./invitation-actions";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Judging" };

interface Row {
  competition: { id: string; title: string; status: CompetitionStatus; judgingMethod: string; resultsBy: string | null };
  status: "invited" | "active"; conflictsDeclared: boolean;
}

export default async function JudgingPage() {
  const tr = await getTr();
  await requireMe("/me/judging");
  const { data } = await serverApi<{ data: Row[] }>("/me/judging");
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Gavel className="size-7 text-volt-400" aria-hidden /><Tr>{"Judging"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Competitions where a business invited you to its expert panel. Declare any conflicts of interest before you score."}</Tr></p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Gavel className="size-6" aria-hidden />} title={tr("No judging invitations")}><Tr>{"When a business invites you to judge, it shows up here."}</Tr></EmptyState>
      ) : (
        <ul className="mt-8 space-y-3">
          {data.map((r) => (
            <li key={r.competition.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-semibold"><bdi>{r.competition.title}</bdi></p>
                <p className="text-sm text-ink-400"><Tr>{String(STATUS_LABEL[r.competition.status] ?? "")}</Tr><Tr>{r.status === "active" ? (r.conflictsDeclared ? " · conflicts declared" : " · declare conflicts before scoring") : ""}</Tr></p>
              </div>
              {r.status === "invited" ? <InvitationActions competitionId={r.competition.id} /> : (
                <>
                  <Badge tone="success"><Tr>{"On the panel"}</Tr></Badge>
                  <ButtonLink href={`/me/judging/${r.competition.id}`} size="sm"><Tr>{r.competition.status === "judging" ? "Score entries" : "Open"}</Tr></ButtonLink>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { notFound } from "next/navigation";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, type ManageData } from "@/lib/competition-types";
import { serverApi, ServerApiError } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { Builder } from "./builder";
import { Operations } from "./operations";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Competition" };

export default async function CompetitionPage({ params }: { params: Promise<{ businessId: string; competitionId: string }> }) {
  const tr = await getTr();
  const { businessId, competitionId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!/^[0-9a-f-]{36}$/i.test(competitionId)) notFound();
  const p = ws.membership.permissions;
  if (!["campaigns.manage", "competitions.judge", "analytics.view"].some((x) => p.includes(x as never))) return <><PageHeader title={tr("Competition")} /><PermissionDenied what="competitions" /></>;
  let data: ManageData;
  try {
    data = await serverApi<ManageData>(`/competitions/${competitionId}/manage`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const isDraft = data.competition.status === "draft";
  return (
    <>
      <PageHeader eyebrow="Competitions" title={data.draft.title} actions={<span className="rounded-full bg-white"><Badge tone={isDraft ? "neutral" : data.competition.status === "active" ? "success" : "info"}><Tr>{String(STATUS_LABEL[data.competition.status] ?? "")}</Tr></Badge></span>} />
      {isDraft && data.permissions.canManage ? <Builder businessId={businessId} businessName={ws.business.name} data={data} /> : <Operations data={data} />}
    </>
  );
}

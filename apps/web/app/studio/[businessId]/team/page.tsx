import { PageHeader } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import type { TeamMember } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { TeamManager } from "./team-manager";
import { getTr } from "@/lib/i18n/server";

export default async function TeamPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const { data: members } = await serverApi<{ data: TeamMember[] }>(`/businesses/${businessId}/members`);
  return (
    <>
      <PageHeader title={tr("Team & roles")} description="Give each person only the access they need. Role changes are enforced on the server and recorded in the activity log." />
      <TeamManager businessId={businessId} businessName={ws.business.name} members={members} myRole={ws.membership.role} canManage={ws.membership.permissions.includes("business.members.manage")} />
    </>
  );
}

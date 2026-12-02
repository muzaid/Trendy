import { notFound } from "next/navigation";
import { PageHeader } from "@/components/studio/page-header";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { VerificationLevels, type LevelState } from "./levels";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Verification" };

export default async function VerificationPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).verification_levels) notFound();
  const r = await serverApi<{ levels: LevelState[]; reviewNote: string; contactEmail: string | null }>(`/businesses/${businessId}/verification`);
  const canManage = ws.membership.permissions.includes("business.settings.manage");
  return (
    <>
      <PageHeader
        title={tr("Verification")}
        description="Each badge says exactly what VYBE checked and until when. Customers see these on your profile. Advertising needs a current registered-business check."
      />
      <Alert kind="info" className="mb-6">{r.reviewNote}</Alert>
      {!canManage && <Alert kind="warning" className="mb-6"><Tr>{"Only owners and admins can request verification. You can see the current status."}</Tr></Alert>}
      <VerificationLevels businessId={businessId} levels={r.levels} contactEmail={r.contactEmail} canManage={canManage} />
    </>
  );
}

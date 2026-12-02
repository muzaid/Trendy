import { Plus } from "lucide-react";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { ButtonLink } from "@/components/ui/button";
import { serverApi } from "@/lib/server";
import type { StudioVideo } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { ContentLibrary } from "./library";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Content" };

export default async function ContentPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const p = ws.membership.permissions;
  const canSee = p.includes("content.manage") || p.includes("content.publish") || p.includes("analytics.view");
  const header = (
    <PageHeader
      title={tr("Content")}
      description="Every video this business has published or drafted, with the last 28 days of performance."
      actions={p.includes("content.publish") && ws.business.status === "active" ? <ButtonLink href={`/create?business=${businessId}`} icon={<Plus className="size-4" aria-hidden />}><Tr>{"Upload video"}</Tr></ButtonLink> : undefined}
    />
  );
  if (!canSee) return <>{header}<PermissionDenied what="the content library" /></>;
  const res = await serverApi<{ data: StudioVideo[]; permissions: { canManage: boolean; canPublish: boolean } }>(`/businesses/${businessId}/content`);
  return (
    <>
      {header}
      <ContentLibrary businessId={businessId} items={res.data} canManage={res.permissions.canManage && ws.business.status === "active"} />
    </>
  );
}

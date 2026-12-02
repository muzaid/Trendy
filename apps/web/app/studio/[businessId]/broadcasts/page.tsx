import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { Broadcasts, type BroadcastList } from "./broadcasts";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Audience & broadcasts" };

export default async function BroadcastsPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = (
    <PageHeader
      title={tr("Audience & broadcasts")}
      description="Send announcements to people who chose to get your updates. Every send shows who'll receive it, who's excluded and why, before it goes out."
    />
  );
  if (!ws.membership.permissions.includes("audience.broadcast")) return <>{header}<PermissionDenied what="broadcasts" /></>;
  const data = await serverApi<BroadcastList>(`/businesses/${businessId}/broadcasts`);
  return <>{header}<Broadcasts businessId={businessId} businessSlug={ws.business.slug} data={data} canSend={ws.business.status === "active"} /></>;
}

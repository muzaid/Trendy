import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import type { SponsorDashboard } from "@/lib/fulfillment-types";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { FulfillmentDashboard } from "./dashboard";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Prize fulfillment" };

export default async function FulfillmentPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ view?: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const { view } = await searchParams;
  const ws = await loadWorkspace(businessId);
  const header = (
    <PageHeader
      title={tr("Prize fulfillment")}
      description="Every prize you promised, from reservation to delivery. Winners' addresses are encrypted and visible only to your fulfilment team; every view is logged."
    />
  );
  if (!ws.membership.permissions.includes("fulfillment.manage")) return <>{header}<PermissionDenied what="prize fulfillment" /></>;
  const data = await serverApi<SponsorDashboard>(`/businesses/${businessId}/fulfillment`);
  return <>{header}<FulfillmentDashboard businessId={businessId} data={data} initialView={view ?? "action"} /></>;
}

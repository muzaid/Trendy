import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import type { Analytics } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { AnalyticsDashboard } from "./dashboard";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ days?: string }> }) {
  const tr = await getTr();
  const [{ businessId }, sp] = await Promise.all([params, searchParams]);
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Analytics")} description="How people discover your business, watch your videos and move toward a purchase." />;
  if (!ws.membership.permissions.includes("analytics.view")) return <>{header}<PermissionDenied what="analytics" /></>;
  const days = ["7", "28", "90"].includes(sp.days ?? "") ? Number(sp.days) : 28;
  const data = await serverApi<Analytics>(`/businesses/${businessId}/analytics?days=${days}`);
  return (
    <>
      {header}
      <AnalyticsDashboard businessId={businessId} data={data} />
    </>
  );
}

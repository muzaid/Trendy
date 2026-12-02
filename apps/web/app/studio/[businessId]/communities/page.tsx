import { notFound } from "next/navigation";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { CommunitiesManager, type StudioCommunity } from "./manager";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Communities" };

export default async function StudioCommunitiesPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).communities) notFound();
  const header = <PageHeader title={tr("Communities")} description="A space for your customers and fans to talk, with your rules. Your team moderates every community; you can also appoint member moderators." />;
  if (!ws.membership.permissions.includes("business.profile.edit")) return <>{header}<PermissionDenied what="communities" /></>;
  const { data } = await serverApi<{ data: StudioCommunity[] }>(`/businesses/${businessId}/communities`);
  return <>{header}<CommunitiesManager businessId={businessId} items={data} /></>;
}

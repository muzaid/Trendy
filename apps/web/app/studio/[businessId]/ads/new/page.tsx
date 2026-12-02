import { notFound } from "next/navigation";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import type { FeedPage } from "@/lib/types";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { BuilderData } from "@/lib/x5-types";
import { CampaignBuilder } from "./builder";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "New campaign" };

export default async function NewCampaignPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).smart_campaigns) notFound();
  const header = <PageHeader eyebrow="Ads" title={tr("New campaign")} description="Choose a goal, then who should see your video, when, and for how much. You'll see labelled estimates and confirm the budget before anything is submitted." />;
  if (!ws.membership.permissions.includes("campaigns.manage")) return <>{header}<PermissionDenied what="ads" /></>;
  const [data, videos] = await Promise.all([
    serverApi<BuilderData>(`/businesses/${businessId}/campaign-builder`),
    serverApi<FeedPage>(`/businesses/${businessId}/videos?limit=24`),
  ]);
  return (
    <>
      {header}
      <CampaignBuilder businessId={businessId} businessName={ws.business.name} data={data}
        videos={videos.data.filter((v) => v.visibility === "public").map((v) => ({ id: v.id, caption: v.caption, posterUrl: v.posterUrl }))} />
    </>
  );
}

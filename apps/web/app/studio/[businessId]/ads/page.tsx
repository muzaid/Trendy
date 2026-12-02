import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import type { FeedPage } from "@/lib/types";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { StudioAds, type AdsData } from "./ads";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Ads" };

export default async function StudioAdsPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Ads")} description="Promote a video to adults in the countries you choose. Every campaign is reviewed, clearly labelled “Sponsored”, paced evenly over its dates and listed in the public ad library." />;
  if (!ws.membership.permissions.includes("campaigns.manage")) return <>{header}<PermissionDenied what="ads" /></>;
  const flags = await getFlags();
  const [ads, videos] = await Promise.all([
    serverApi<AdsData>(`/businesses/${businessId}/ads`),
    serverApi<FeedPage>(`/businesses/${businessId}/videos?limit=24`),
  ]);
  return (
    <>
      {header}
      <StudioAds businessId={businessId} data={ads} videos={videos.data.map((v) => ({ id: v.id, caption: v.caption, posterUrl: v.posterUrl }))}
        verificationStatus={ws.business.verificationStatus} canRequestVerification={ws.membership.permissions.includes("business.settings.manage")} smart={!!flags.smart_campaigns} />
    </>
  );
}

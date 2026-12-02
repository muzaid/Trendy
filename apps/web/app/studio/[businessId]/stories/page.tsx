import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { StudioStories, type StudioStory } from "./stories";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Stories" };

export default async function StoriesPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Stories")} description="Quick updates that disappear after 24 hours. Add a product, competition or link sticker so people can act on them." />;
  if (!ws.membership.permissions.includes("content.publish")) return <>{header}<PermissionDenied what="stories" /></>;
  const [stories, products, comps] = await Promise.all([
    serverApi<{ data: StudioStory[]; available: boolean }>(`/businesses/${businessId}/stories`),
    serverApi<{ data: { id: string; title: string; status: string }[] }>(`/businesses/${businessId}/products`),
    serverApi<{ data: { id: string; title: string; status: string }[] }>(`/businesses/${businessId}/competitions`).catch(() => ({ data: [] })),
  ]);
  return (
    <>
      {header}
      <StudioStories businessId={businessId} slug={ws.business.slug} data={stories} canManage={ws.membership.permissions.includes("content.manage")}
        products={products.data.filter((p) => p.status === "active")} competitions={comps.data.filter((c) => ["scheduled", "active", "submission_closed", "judging", "finalized"].includes(c.status))} />
    </>
  );
}

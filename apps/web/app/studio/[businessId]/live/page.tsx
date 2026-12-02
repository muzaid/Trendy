import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { StudioLive, type StudioEvent } from "./live";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Live events" };

export default async function StudioLivePage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Live events")} description="Schedule live cook-alongs, launches and Q&As. Pin products (with price disclosures), add captions, link a competition, keep replays, and keep chat safe with slow mode, word filters and timeouts." />;
  if (!ws.membership.permissions.includes("campaigns.manage")) return <>{header}<PermissionDenied what="live events" /></>;
  const shopping = !!(await getFlags()).live_shopping;
  const [events, products, comps] = await Promise.all([
    serverApi<{ data: StudioEvent[]; available: boolean; provider: { name: string; mock: boolean } }>(`/businesses/${businessId}/live`),
    serverApi<{ data: { id: string; title: string }[] }>(`/businesses/${businessId}/products`),
    serverApi<{ data: { id: string; title: string; status: string }[] }>(`/businesses/${businessId}/competitions`),
  ]);
  return <>{header}<StudioLive businessId={businessId} data={events} products={products.data} competitions={comps.data.filter((c) => !["draft", "cancelled"].includes(c.status))} shopping={shopping} /></>;
}

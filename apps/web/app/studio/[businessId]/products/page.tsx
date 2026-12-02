import { Plus } from "lucide-react";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { ButtonLink } from "@/components/ui/button";
import { serverApi } from "@/lib/server";
import type { ProductDto } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { CatalogList } from "./catalog-list";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Products" };

export default async function ProductsPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const p = ws.membership.permissions;
  const canManage = p.includes("catalog.manage") && ws.business.status === "active";
  const header = (
    <PageHeader
      title={tr("Products")}
      description="Your catalog. Customers buy on your own checkout — VYBE sends them there and counts the clicks."
      actions={canManage ? <ButtonLink href={`/studio/${businessId}/products/new`} icon={<Plus className="size-4" aria-hidden />}><Tr>{"Add product"}</Tr></ButtonLink> : undefined}
    />
  );
  if (!p.includes("catalog.manage") && !p.includes("analytics.view") && !p.includes("content.publish")) return <>{header}<PermissionDenied what="the product catalog" /></>;
  const { data } = await serverApi<{ data: ProductDto[] }>(`/businesses/${businessId}/catalog`);
  return <>{header}<CatalogList businessId={businessId} items={data} canManage={canManage} /></>;
}

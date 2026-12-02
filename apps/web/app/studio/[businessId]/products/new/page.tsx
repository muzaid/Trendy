import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import type { Category, Country } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { ProductEditor } from "../product-editor";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Add product" };

export default async function NewProductPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!ws.membership.permissions.includes("catalog.manage")) return <><PageHeader title={tr("Add product")} /><PermissionDenied what="the product catalog" /></>;
  const [{ data: categories }, { data: countries }] = await Promise.all([serverApi<{ data: Category[] }>("/categories"), serverApi<{ data: Country[] }>("/countries")]);
  const currency = countries.find((c) => c.code === ws.business.country)?.currency ?? "USD";
  return (
    <>
      <PageHeader eyebrow="Products" title={tr("Add product")} />
      <ProductEditor businessId={businessId} categories={categories} countries={countries} defaultCurrency={currency} defaultCategory={ws.business.category?.slug ?? null} />
    </>
  );
}

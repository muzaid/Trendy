import { notFound } from "next/navigation";
import { PageHeader } from "@/components/studio/page-header";
import { serverApi, ServerApiError } from "@/lib/server";
import type { Category, Country, ProductDto } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { ProductEditor } from "../product-editor";

export const metadata = { title: "Edit product" };

export default async function EditProductPage({ params }: { params: Promise<{ businessId: string; productId: string }> }) {
  const { businessId, productId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!/^[0-9a-f-]{36}$/i.test(productId)) notFound();
  let product: ProductDto;
  try {
    product = (await serverApi<{ product: ProductDto }>(`/products/${productId}/manage`)).product;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  if (product.business.id !== businessId) notFound();
  const [{ data: categories }, { data: countries }] = await Promise.all([serverApi<{ data: Category[] }>("/categories"), serverApi<{ data: Country[] }>("/countries")]);
  return (
    <>
      <PageHeader eyebrow="Products" title={product.title} />
      <ProductEditor
        businessId={businessId} categories={categories} countries={countries} defaultCurrency={product.currency} defaultCategory={product.category?.slug ?? null}
        product={product} readOnly={!ws.membership.permissions.includes("catalog.manage") || ws.business.status !== "active"}
      />
    </>
  );
}

import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { serverApi } from "@/lib/server";
import type { Category } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { BusinessProfileForm } from "./form";
import { getTr } from "@/lib/i18n/server";

export default async function ProfilePage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const canEdit = ws.membership.permissions.includes("business.profile.edit");
  const { data: categories } = await serverApi<{ data: Category[] }>("/categories");
  return (
    <>
      <PageHeader title={tr("Business profile")} description="How your business appears to customers across VYBE. Changes are logged in the activity log." />
      {canEdit ? <BusinessProfileForm ws={ws} categories={categories} /> : <PermissionDenied what="edit the business profile" />}
    </>
  );
}

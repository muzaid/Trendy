import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseThread } from "@/components/support/case-thread";
import { serverApi, ServerApiError } from "@/lib/server";
import type { SupportCaseDetail } from "@/lib/support-types";
import { loadWorkspace } from "@/lib/workspace";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Support case" };

export default async function StudioCasePage({ params }: { params: Promise<{ businessId: string; caseId: string }> }) {
  const { businessId, caseId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(caseId)) notFound();
  await loadWorkspace(businessId);
  let c: SupportCaseDetail;
  try {
    c = (await serverApi<{ case: SupportCaseDetail }>(`/support/cases/${caseId}`)).case;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  if (c.business?.id !== businessId) notFound();
  return (
    <div className="max-w-3xl">
      <Link href={`/studio/${businessId}/support`} className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft className="size-4" aria-hidden /><Tr>{"All cases"}</Tr></Link>
      <CaseThread c={c} tone="light" />
    </div>
  );
}

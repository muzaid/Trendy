import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseThread } from "@/components/support/case-thread";
import { getT } from "@/lib/i18n/server";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import type { SupportCaseDetail } from "@/lib/support-types";

export const metadata = { title: "Support case" };

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireMe(`/support/${id}`);
  const t = await getT();
  let c: SupportCaseDetail;
  try {
    c = (await serverApi<{ case: SupportCaseDetail }>(`/support/cases/${id}`)).case;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link href="/support" className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-300 hover:text-white"><ArrowLeft className="size-4" aria-hidden />{t("support.backToList")}</Link>
      <CaseThread c={c} />
    </div>
  );
}

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollabView } from "@/components/creators/collab-view";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import type { CollabDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Collaboration" };

export default async function CollabPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireMe(`/me/collaborations/${id}`);
  let c: CollabDto;
  try {
    c = (await serverApi<{ collaboration: CollabDto }>(`/collaborations/${id}`)).collaboration;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const vids = c.actions.includes("submit") ? (await serverApi<{ data: (VideoDto & { status: string })[] }>("/me/videos")).data.filter((v) => v.status === "published") : [];
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link href="/me/creator?tab=work" className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-300 hover:text-white"><ArrowLeft className="size-4" aria-hidden /><Tr>{"Collaborations"}</Tr></Link>
      <CollabView c={c} myVideos={vids} />
    </div>
  );
}

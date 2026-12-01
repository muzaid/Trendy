import { Lock, PlayCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { serverApi, ServerApiError } from "@/lib/server";
import type { LiveReplay } from "@/lib/x5-types";
import { ReplayPlayer } from "./replay-player";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Live replay" };

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let data: { replay: LiveReplay };
  try { data = await serverApi<{ replay: LiveReplay }>(`/live/${id}/replay`); }
  catch (e) {
    if (e instanceof ServerApiError && e.status === 404) {
      return (
        <div className="mx-auto max-w-xl px-5 py-16">
          <EmptyState tone="dark" icon={<PlayCircle className="size-6" aria-hidden />} title={tr("This replay isn't available")} action={<ButtonLink href={`/live/${id}`} variant="secondary"><Tr>{"Back to the event"}</Tr></ButtonLink>}><Tr>{"Replays stay up for 30 days after a live ends, if the business keeps them."}</Tr></EmptyState>
        </div>
      );
    }
    if (e instanceof ServerApiError && (e.status === 401 || e.status === 403)) {
      return (
        <div className="mx-auto max-w-xl px-5 py-16">
          <EmptyState tone="dark" icon={<Lock className="size-6" aria-hidden />} title={tr("You can't watch this replay")} action={e.status === 401 ? <ButtonLink href={`/login?next=/live/${id}/replay`}><Tr>{"Log in"}</Tr></ButtonLink> : undefined}>{e.message}</EmptyState>
        </div>
      );
    }
    throw e;
  }
  return <ReplayPlayer replay={data.replay} />;
}

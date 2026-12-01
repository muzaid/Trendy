import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import { LiveRoom, type RoomData } from "./room";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Live" };

export default async function LiveRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = await getMe().catch(() => null);
  let data: RoomData;
  try { data = await serverApi<RoomData>(`/live/${id}`); }
  catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    if (e instanceof ServerApiError && (e.status === 401 || e.status === 403)) {
      return (
        <div className="mx-auto max-w-xl px-5 py-16">
          <EmptyState tone="dark" icon={<Lock className="size-6" aria-hidden />} title={tr("You can't watch this event")} action={e.status === 401 ? <ButtonLink href={`/login?next=/live/${id}`}><Tr>{"Log in"}</Tr></ButtonLink> : undefined}>{e.message}</EmptyState>
        </div>
      );
    }
    throw e;
  }
  return <LiveRoom id={id} initial={data} signedIn={!!me} />;
}

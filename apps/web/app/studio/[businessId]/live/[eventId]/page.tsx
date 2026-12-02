import { notFound } from "next/navigation";
import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import { serverApi, ServerApiError } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { LiveSummary } from "@/lib/x5-types";
import type { RoomData } from "@/app/(consumer)/live/[id]/room";
import { ControlRoom } from "./control-room";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Live control room" };

export default async function ControlRoomPage({ params }: { params: Promise<{ businessId: string; eventId: string }> }) {
  const tr = await getTr();
  const { businessId, eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) notFound();
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).live_shopping) notFound();
  if (!ws.membership.permissions.includes("campaigns.manage")) return <><PageHeader title={tr("Live control room")} /><PermissionDenied what="live events" /></>;
  let room: RoomData;
  try { room = await serverApi<RoomData>(`/live/${eventId}`); } catch (e) { if (e instanceof ServerApiError && e.status === 404) notFound(); throw e; }
  if (room.event.business.slug !== ws.business.slug || !room.viewer.isModerator) notFound();
  const ended = ["ended", "stopped"].includes(room.event.status);
  const summary = ended && ws.membership.permissions.includes("analytics.view") ? await serverApi<LiveSummary>(`/live/${eventId}/summary`) : null;
  return (
    <>
      <PageHeader eyebrow={room.event.broadcastLabel ?? "Live"} title={room.event.title} description="Health, pinned products, captions and the replay for this event. Chat moderation and the emergency stop are in the live room." />
      <ControlRoom businessId={businessId} eventId={eventId} initial={room} summary={summary} />
    </>
  );
}

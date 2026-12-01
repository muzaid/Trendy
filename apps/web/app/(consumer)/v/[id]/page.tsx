import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/feedback";
import { SingleVideo } from "@/components/video/single-video";
import { serverApi, ServerApiError } from "@/lib/server";
import { shareMeta } from "@/lib/share-meta";
import type { VideoDto } from "@/lib/types";

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await serverApi<{ video: VideoDto; preview?: boolean }>(`/videos/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { video } = await load((await params).id);
  const who = video.business?.name ?? `@${video.creator.handle}`;
  return shareMeta(`${who}: ${video.caption.slice(0, 60) || "Video"}`, video.caption.slice(0, 160) || `Watch ${who} on VYBE`, "video.other");
}

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { video, preview } = await load((await params).id);
  return (
    <div className="mx-auto max-w-6xl px-0 md:px-5 md:py-6">
      {preview && (
        <div className="px-4 pt-4 md:px-0 md:pt-0">
          <Alert kind="warning" title="Private preview">
            This video isn&apos;t publicly visible ({video.status}{video.visibility !== "public" ? `, ${video.visibility}` : ""}). Only you and your team can see it.{" "}
            {video.business && <Link className="font-semibold underline" href={`/studio/${video.business.id}/content`}>Manage in Studio</Link>}
          </Alert>
        </div>
      )}
      <SingleVideo video={video} />
    </div>
  );
}

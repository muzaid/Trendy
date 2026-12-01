"use client";

import { useState } from "react";
import type { VideoDto } from "@/lib/types";
import { CommentsPanel } from "./comments-panel";
import { VideoSlide } from "./video-slide";
import { Dialog } from "@/components/ui/dialog";
import { Tr } from "@/components/i18n/tr";

/** Video page: player plus an always-visible comments column on desktop. */
export function SingleVideo({ video }: { video: VideoDto }) {
  const [muted, setMuted] = useState(true);
  const [following, setFollowing] = useState(video.viewer.followingBusiness);
  const [commentDelta, setCommentDelta] = useState(0);
  const [sheet, setSheet] = useState(false);
  const v = { ...video, viewer: { ...video.viewer, followingBusiness: following }, counts: { ...video.counts, comments: video.counts.comments + commentDelta } };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="h-[calc(100dvh-4rem-4.5rem)] md:h-[calc(100dvh-7rem)]">
        <VideoSlide
          video={v}
          active
          preload
          cb={{
            muted,
            onToggleMute: () => setMuted((m) => !m),
            onFollowChange: (_b, f) => setFollowing(f),
            onOpenComments: () => setSheet(true),
          }}
        />
      </div>
      <aside className="hidden h-[calc(100dvh-7rem)] overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10 lg:flex lg:flex-col">
        <h2 className="border-b border-white/10 px-5 py-4 font-display text-lg font-semibold"><Tr>{"Comments ·"}</Tr>{" "}{v.counts.comments}</h2>
        <div className="min-h-0 flex-1"><CommentsPanel videoId={video.id} onCountChange={(d) => setCommentDelta((x) => x + d)} /></div>
      </aside>
      <Dialog open={sheet} onClose={() => setSheet(false)} title={`Comments · ${v.counts.comments}`} variant="sheet">
        {sheet && <CommentsPanel videoId={video.id} onCountChange={(d) => setCommentDelta((x) => x + d)} />}
      </Dialog>
    </div>
  );
}

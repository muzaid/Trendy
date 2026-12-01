"use client";

import { Download } from "lucide-react";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { deliverFile, recordingType, renderBrandedVideo } from "@/lib/branded-video";
import type { VideoDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/** "Save video": a copy with the VYBE watermark and the creator's handle, for posting on other apps. */
export function SaveVideoRow({ v, className }: { v: VideoDto; className: string }) {
  const tr = useTr();
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const [ready, setReady] = useState<{ blob: Blob; name: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  if (v.sponsored || v.visibility !== "public" || typeof window === "undefined" || !recordingType()) return null;

  async function save() {
    // Sharing a file needs a fresh tap, so a finished video is handed over on the next tap.
    if (ready) { await deliverFile(ready.blob, ready.name); setReady(null); return; }
    if (progress !== null) { abort.current?.abort(); return; }
    abort.current = new AbortController();
    setProgress(0);
    try {
      const cta = v.competition?.status === "active" ? `Join ${v.competition.title} on VYBE` : v.business ? `Find ${v.business.name} on VYBE` : "Watch more on VYBE";
      const { blob, ext } = await renderBrandedVideo({ src: v.playbackUrl, handle: v.creator.handle, cta }, setProgress, abort.current.signal);
      setReady({ blob, name: `vybe-${v.creator.handle}-${v.id.slice(0, 8)}.${ext}` });
      toast("success", tr("Your video is ready. Tap it again to save."));
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") toast("error", e instanceof Error ? e.message : "Couldn't save the video");
    } finally {
      setProgress(null);
      abort.current = null;
    }
  }

  return (
    <button type="button" className={className} onClick={() => void save()} aria-live="polite">
      <Download className="size-5 text-ink-300" aria-hidden />
      <Tr>{ready ? <span className="font-semibold text-volt-400"><Tr>{"Video ready: tap to save"}</Tr></span> : progress === null ? "Save video" : <><Tr>{"Preparing your video…"}</Tr>{" "}{Math.round(progress * 100)}% <span className="ms-auto text-xs text-ink-400"><Tr>{"Tap to cancel"}</Tr></span></>}</Tr>
    </button>
  );
}

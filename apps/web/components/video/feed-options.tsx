"use client";

import { EyeOff, Flag, Info, MinusCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useFlag } from "@/components/i18n/provider";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { SaveVideoRow } from "./save-video";
import { api, ApiError } from "@/lib/api";
import type { VideoDto } from "@/lib/types";

/**
 * "Why am I seeing this?" and the viewer's own feed controls. Reasons come from the API and only use signals the
 * viewer gave (follows, chosen interests, likes and saves, country).
 */
export function FeedOptions({ v, open, onClose, onReport, signedIn, onHidden }: { v: VideoDto & { reasons?: string[] }; open: boolean; onClose: () => void; onReport: () => void; signedIn: boolean; onHidden?: () => void }) {
  const toast = useToast();
  const controls = useFlag("feed_controls");
  const [busy, setBusy] = useState<string | null>(null);

  async function send(kind: "hide_video" | "less_business" | "less_category", targetId: string, ok: string) {
    setBusy(kind);
    try { await api("/feed/feedback", { method: "POST", body: { kind, targetId } }); toast("success", ok); onClose(); if (kind === "hide_video") onHidden?.(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save that"); }
    finally { setBusy(null); }
  }

  const row = "flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-start text-sm font-medium hover:bg-white/5 disabled:opacity-50";
  return (
    <Dialog open={open} onClose={onClose} title="About this video" variant="sheet">
      <div className="space-y-2 p-5">
        {v.sponsored ? (
          <div className="rounded-2xl bg-white/[0.04] p-4 text-sm"><p className="flex items-center gap-2 font-semibold"><Info className="size-4 text-gold-400" aria-hidden />Why you&apos;re seeing this</p><p className="mt-1 text-ink-200">It&apos;s a sponsored placement from {v.business?.name}. <Link href="/ads/library" className="underline">See the ad library</Link>.</p></div>
        ) : v.reasons?.length ? (
          <div className="rounded-2xl bg-white/[0.04] p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold"><Info className="size-4 text-volt-400" aria-hidden />Why you&apos;re seeing this</p>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-ink-200">{v.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            {signedIn && <Link href="/me/settings/feed" className="mt-2 inline-block text-xs text-ink-300 underline">Manage your feed</Link>}
          </div>
        ) : null}
        {signedIn && controls && !v.sponsored && (
          <>
            <button type="button" className={row} disabled={!!busy} onClick={() => send("hide_video", v.id, "We won't show this video again")}><EyeOff className="size-5 text-ink-300" aria-hidden />Not interested in this video</button>
            {v.business && <button type="button" className={row} disabled={!!busy} onClick={() => send("less_business", v.business!.id, `You'll see less from ${v.business!.name}`)}><MinusCircle className="size-5 text-ink-300" aria-hidden />Show less from {v.business.name}</button>}
            {v.business?.category && <button type="button" className={row} disabled={!!busy} onClick={() => send("less_category", v.business!.category!, "You'll see less of this topic")}><MinusCircle className="size-5 text-ink-300" aria-hidden />Show less of this topic</button>}
          </>
        )}
        <SaveVideoRow v={v} className={row} />
        <button type="button" className={row} onClick={() => { onClose(); onReport(); }}><Flag className="size-5 text-ink-300" aria-hidden />Report this video</button>
      </div>
    </Dialog>
  );
}

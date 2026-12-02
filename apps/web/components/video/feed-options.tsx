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
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/**
 * "Why am I seeing this?" and the viewer's own feed controls. Reasons come from the API and only use signals the
 * viewer gave (follows, chosen interests, likes and saves, country).
 */
export function FeedOptions({ v, open, onClose, onReport, signedIn, onHidden }: { v: VideoDto & { reasons?: string[] }; open: boolean; onClose: () => void; onReport: () => void; signedIn: boolean; onHidden?: () => void }) {
  const tr = useTr();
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
    <Dialog open={open} onClose={onClose} title={tr("About this video")} variant="sheet">
      <div className="space-y-2 p-5">
        {v.sponsored ? (
          <div className="rounded-2xl bg-white/[0.04] p-4 text-sm"><p className="flex items-center gap-2 font-semibold"><Info className="size-4 text-gold-400" aria-hidden /><Tr>{"Why you're seeing this"}</Tr></p><p className="mt-1 text-ink-200"><Tr>{"It's a sponsored placement from"}</Tr>{" "}<bdi>{v.business?.name}</bdi>. <Link href="/ads/library" className="underline"><Tr>{"See the ad library"}</Tr></Link>.</p></div>
        ) : v.reasons?.length ? (
          <div className="rounded-2xl bg-white/[0.04] p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold"><Info className="size-4 text-volt-400" aria-hidden /><Tr>{"Why you're seeing this"}</Tr></p>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-ink-200">{v.reasons.map((r) => <li key={r}><Tr>{r}</Tr></li>)}</ul>
            {signedIn && <Link href="/me/settings/feed" className="mt-2 inline-block text-xs text-ink-300 underline"><Tr>{"Manage your feed"}</Tr></Link>}
          </div>
        ) : null}
        {signedIn && controls && !v.sponsored && (
          <>
            <button type="button" className={row} disabled={!!busy} onClick={() => send("hide_video", v.id, "We won't show this video again")}><EyeOff className="size-5 text-ink-300" aria-hidden /><Tr>{"Not interested in this video"}</Tr></button>
            {v.business && <button type="button" className={row} disabled={!!busy} onClick={() => send("less_business", v.business!.id, `You'll see less from ${v.business!.name}`)}><MinusCircle className="size-5 text-ink-300" aria-hidden /><Tr>{"Show less from"}</Tr>{" "}<bdi>{v.business.name}</bdi></button>}
            {v.business?.category && <button type="button" className={row} disabled={!!busy} onClick={() => send("less_category", v.business!.category!, "You'll see less of this topic")}><MinusCircle className="size-5 text-ink-300" aria-hidden /><Tr>{"Show less of this topic"}</Tr></button>}
          </>
        )}
        <SaveVideoRow v={v} className={row} />
        <button type="button" className={row} onClick={() => { onClose(); onReport(); }}><Flag className="size-5 text-ink-300" aria-hidden /><Tr>{"Report this video"}</Tr></button>
      </div>
    </Dialog>
  );
}

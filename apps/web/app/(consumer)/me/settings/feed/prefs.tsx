"use client";

import { RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";

export interface FeedPref { kind: string; targetId: string; label: string; createdAt: string }

export function FeedPrefs({ initial }: { initial: FeedPref[] }) {
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);

  async function remove(p?: FeedPref) {
    setBusy(p ? `${p.kind}:${p.targetId}` : "all");
    try {
      await api(`/me/feed-preferences${p ? `?kind=${encodeURIComponent(p.kind)}&targetId=${encodeURIComponent(p.targetId)}` : ""}`, { method: "DELETE" });
      setItems(p ? items.filter((x) => x !== p) : []);
      toast("success", p ? "Removed" : "Your feed was reset");
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); }
    finally { setBusy(null); }
  }

  return (
    <section className="mt-6 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10" aria-labelledby="less">
      <h2 id="less" className="font-display text-lg font-semibold"><Tr>{"Things you asked to see less of"}</Tr></h2>
      {items.length === 0 ? <p className="mt-2 text-sm text-ink-300"><Tr>{"Nothing yet. Use “…” on any video to hide it or see less of a business or topic."}</Tr></p> : (
        <ul className="mt-3 divide-y divide-white/10">
          {items.map((p) => (
            <li key={`${p.kind}:${p.targetId}`} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span><Tr>{String(p.label ?? "")}</Tr></span>
              <button type="button" onClick={() => remove(p)} disabled={!!busy} aria-label={`Undo: ${p.label}`} className="rounded-full p-1.5 text-ink-300 hover:bg-white/10 hover:text-white"><X className="size-4" aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" className="mt-4" icon={<RotateCcw className="size-4" aria-hidden />} loading={busy === "all"} disabled={!items.length}
        onClick={() => { if (window.confirm("Reset your feed? Everything you hid or asked to see less of will be cleared.")) void remove(); }}><Tr>{"Reset recommendations"}</Tr></Button>
    </section>
  );
}

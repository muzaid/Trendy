"use client";

import clsx from "clsx";
import { AlertTriangle, Bell, CheckCheck, Gift, Snowflake, Trophy, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { api } from "@/lib/api";

export interface Note { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }

function iconFor(type: string) {
  if (type.includes("frozen")) return Snowflake;
  if (type.includes("overdue") || type.includes("dispute") || type.includes("delayed") || type.includes("expired")) return AlertTriangle;
  if (type.includes("shipped") || type.includes("delivered")) return Truck;
  if (type.startsWith("prize.awarded")) return Trophy;
  if (type.startsWith("prize") || type.startsWith("fulfillment")) return Gift;
  return Bell;
}

/** Only same-site relative links are followed (links are generated server-side, but never trust a URL blindly). */
const safeLink = (l: string | null) => (l && l.startsWith("/") && !l.startsWith("//") ? l : null);

export function NotificationList({ initial, nextBefore }: { initial: Note[]; nextBefore: string | null }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [before, setBefore] = useState(nextBefore);
  const [busy, setBusy] = useState(false);
  const unread = items.filter((n) => !n.readAt).length;

  async function open(n: Note) {
    if (!n.readAt) {
      setItems((s) => s.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      await api(`/me/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
    }
    const href = safeLink(n.link);
    if (href) router.push(href);
  }
  async function readAll() {
    await api("/me/notifications/read-all", { method: "POST" });
    setItems((s) => s.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
    router.refresh();
  }
  async function more() {
    if (!before) return;
    setBusy(true);
    try {
      const r = await api<{ data: Note[]; nextBefore: string | null }>(`/me/notifications?limit=30&before=${encodeURIComponent(before)}`);
      setItems((s) => [...s, ...r.data]);
      setBefore(r.nextBefore);
    } finally { setBusy(false); }
  }

  if (!items.length) return <EmptyState tone="dark" className="mt-8" icon={<Bell className="size-6" aria-hidden />} title="You're all caught up">We&apos;ll let you know when something needs your attention.</EmptyState>;
  return (
    <>
      <div className="mt-6 flex items-center justify-between">
        <p className="text-sm text-ink-400">{unread} unread</p>
        <Button size="sm" variant="ghost" className="text-ink-200" icon={<CheckCheck className="size-4" aria-hidden />} disabled={!unread} onClick={readAll}>Mark all read</Button>
      </div>
      <ul className="mt-2 divide-y divide-white/5 overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
        {items.map((n) => {
          const Icon = iconFor(n.type);
          return (
            <li key={n.id}>
              <button onClick={() => open(n)} className={clsx("flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-white/[0.04]", !n.readAt && "bg-volt-400/[0.04]")}>
                <span className={clsx("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl", !n.readAt ? "bg-volt-400/15 text-volt-400" : "bg-white/5 text-ink-400")}><Icon className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className={clsx("block text-sm", !n.readAt ? "font-semibold text-white" : "text-ink-200")}>{n.title}</span>
                  {n.body && <span className="mt-0.5 block text-sm text-ink-400">{n.body}</span>}
                  <span className="mt-1 block text-xs text-ink-500"><LocalTime iso={n.createdAt} style="relative" /></span>
                </span>
                {!n.readAt && <span className="mt-2 size-2 shrink-0 rounded-full bg-volt-400" aria-label="Unread" />}
              </button>
            </li>
          );
        })}
      </ul>
      {before && <div className="mt-4 flex justify-center"><Button variant="secondary" size="sm" loading={busy} onClick={more}>Older</Button></div>}
    </>
  );
}

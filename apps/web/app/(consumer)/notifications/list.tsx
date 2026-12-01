"use client";

import clsx from "clsx";
import { AlertTriangle, Bell, CheckCheck, Gift, Megaphone, MessageCircle, ShieldAlert, Snowflake, Trophy, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface Note { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string; fromBusiness?: { id: string; name: string; slug: string } | null }

function iconFor(type: string) {
  if (type.includes("frozen")) return Snowflake;
  if (type.includes("overdue") || type.includes("dispute") || type.includes("delayed") || type.includes("expired")) return AlertTriangle;
  if (type.includes("shipped") || type.includes("delivered")) return Truck;
  if (type.startsWith("prize.awarded")) return Trophy;
  if (type.startsWith("message") || type.startsWith("inbox")) return MessageCircle;
  if (type.startsWith("broadcast") || type === "competition.update") return Megaphone;
  if (type.startsWith("security")) return ShieldAlert;
  if (type.startsWith("prize") || type.startsWith("fulfillment")) return Gift;
  return Bell;
}

/** Only same-site relative links are followed (links are generated server-side, but never trust a URL blindly). */
const safeLink = (l: string | null) => (l && l.startsWith("/") && !l.startsWith("//") ? l : null);

export function NotificationList({ initial, nextBefore }: { initial: Note[]; nextBefore: string | null }) {
  const tr = useTr();
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [before, setBefore] = useState(nextBefore);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<Record<string, string>>({});
  const toast = useToast();
  const unread = items.filter((n) => !n.readAt).length;

  async function open(n: Note) {
    const href = safeLink(n.link);
    setItems((s) => s.map((x) => (x.id === n.id ? { ...x, readAt: x.readAt ?? new Date().toISOString() } : x)));
    // Opening a link counts as a click (aggregate stats for business updates); otherwise just mark read.
    if (href) await api(`/me/notifications/${n.id}/click`, { method: "POST" }).catch(() => {});
    else if (!n.readAt) await api(`/me/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
    if (href) router.push(href);
  }
  async function stop(n: Note, kind: "unsubscribe" | "report") {
    try {
      await api(`/me/notifications/${n.id}/${kind}`, { method: "POST", body: kind === "report" ? { reason: "spam" } : undefined });
      setStopped((s) => ({ ...s, [n.fromBusiness!.id]: kind }));
      toast("success", kind === "report" ? `Reported — you won't get updates from ${n.fromBusiness!.name}` : `You won't get updates from ${n.fromBusiness!.name}`);
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); }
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

  if (!items.length) return <EmptyState tone="dark" className="mt-8" icon={<Bell className="size-6" aria-hidden />} title={tr("You're all caught up")}><Tr>{"We'll let you know when something needs your attention."}</Tr></EmptyState>;
  return (
    <>
      <div className="mt-6 flex items-center justify-between">
        <p className="text-sm text-ink-400">{unread}{" "}<Tr>{"unread"}</Tr></p>
        <Button size="sm" variant="ghost" className="text-ink-200" icon={<CheckCheck className="size-4" aria-hidden />} disabled={!unread} onClick={readAll}><Tr>{"Mark all read"}</Tr></Button>
      </div>
      <ul className="mt-2 divide-y divide-white/5 overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
        {items.map((n) => {
          const Icon = iconFor(n.type);
          return (
            <li key={n.id}>
              <button onClick={() => open(n)} className={clsx("flex w-full items-start gap-3 px-4 py-4 text-start hover:bg-white/[0.04]", !n.readAt && "bg-volt-400/[0.04]")}>
                <span className={clsx("mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl", !n.readAt ? "bg-volt-400/15 text-volt-400" : "bg-white/5 text-ink-400")}><Icon className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className={clsx("block text-sm", !n.readAt ? "font-semibold text-white" : "text-ink-200")}><bdi><Tr>{String(n.title ?? "")}</Tr></bdi></span>
                  {n.body && <span className="mt-0.5 block text-sm text-ink-400"><bdi>{n.body}</bdi></span>}
                  <span className="mt-1 block text-xs text-ink-500"><LocalTime iso={n.createdAt} style="relative" /></span>
                </span>
                {!n.readAt && <span className="mt-2 size-2 shrink-0 rounded-full bg-volt-400" aria-label={tr("Unread")} />}
              </button>
              {n.fromBusiness && (
                <div className="flex flex-wrap items-center gap-2 px-4 pb-3 ps-16 text-xs text-ink-400">
                  <span><Tr>{"Update from"}</Tr>{" "}<Link href={`/b/${n.fromBusiness.slug}`} className="underline hover:text-white"><bdi>{n.fromBusiness.name}</bdi></Link>{" "}<Tr>{"· you opted in"}</Tr></span>
                  {stopped[n.fromBusiness.id] ? <span className="text-ink-300"><Tr>{stopped[n.fromBusiness.id] === "report" ? "Reported" : "Unsubscribed"}</Tr></span> : (
                    <>
                      <button onClick={() => stop(n, "unsubscribe")} className="rounded-full px-2 py-1 font-semibold text-ink-200 ring-1 ring-white/10 hover:bg-white/5"><Tr>{"Stop updates"}</Tr></button>
                      <button onClick={() => stop(n, "report")} className="rounded-full px-2 py-1 font-semibold text-ink-200 ring-1 ring-white/10 hover:bg-white/5"><Tr>{"Report spam"}</Tr></button>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {before && <div className="mt-4 flex justify-center"><Button variant="secondary" size="sm" loading={busy} onClick={more}><Tr>{"Older"}</Tr></Button></div>}
    </>
  );
}

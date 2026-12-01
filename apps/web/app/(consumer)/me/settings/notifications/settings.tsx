"use client";

import clsx from "clsx";
import { Clock3, Lock, Mail, MailWarning, Smartphone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

type Channel = "in_app" | "email";
interface Prefs {
  channels: Record<string, Record<Channel, boolean>>;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
  maxAnnouncementsPerWeek: number;
}
export interface PrefsResponse {
  preferences: Prefs;
  categories: { key: string; label: string; description: string; locked: Channel[]; marketing: boolean }[];
  channels: { key: string; label: string; available: boolean; note?: string }[];
  marketingEmail: boolean;
  subscriptions: { businessId: string; name: string; slug: string; logoUrl: string | null; status: "subscribed" | "unsubscribed"; since: string }[];
  blocked: { id: string; name: string; slug: string }[];
}

const REASON: Record<string, string> = {
  preference_off: "You turned this off", email_unverified: "Email not confirmed yet", no_marketing_consent: "No marketing email consent",
  quiet_hours: "Waiting for your quiet hours to end", account_inactive: "Account restricted",
};

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={clsx("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed", checked ? "bg-volt-400" : "bg-white/15", disabled && "opacity-60")}>
      <span className={clsx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px] rtl:-translate-x-[22px] bg-ink-950" : "translate-x-0.5 rtl:-translate-x-0.5")} />
    </button>
  );
}

export function NotificationSettings({ initial, emailVerified, log }: { initial: PrefsResponse; emailVerified: boolean; log: { id: string; title: string; status: string; reason: string | null; scheduledFor: string | null; sentAt: string | null; createdAt: string }[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [p, setP] = useState(initial.preferences);
  const [marketing, setMarketing] = useState(initial.marketingEmail);
  const [subs, setSubs] = useState(initial.subscriptions);
  const [blocked, setBlocked] = useState(initial.blocked);
  const zones = useMemo(() => {
    try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return ["UTC"]; }
  }, []);

  async function save(patch: Record<string, unknown>, ok = "Saved") {
    try {
      const r = await api<{ preferences: Prefs }>("/me/notification-preferences", { method: "PATCH", body: patch });
      setP(r.preferences);
      toast("success", ok);
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); }
  }
  const setChannel = (cat: string, ch: Channel, v: boolean) => {
    setP((s) => ({ ...s, channels: { ...s.channels, [cat]: { ...s.channels[cat]!, [ch]: v } } }));
    void save({ channels: { [cat]: { [ch]: v } } });
  };

  return (
    <div className="mt-8 space-y-8">
      {!emailVerified && (
        <div className="flex gap-3 rounded-2xl bg-gold-400/10 p-4 text-sm ring-1 ring-gold-500/30">
          <MailWarning className="mt-0.5 size-5 shrink-0 text-gold-400" aria-hidden />
          <p className="text-ink-200"><Tr>{"Confirm your email to receive email notifications. Until then, only security notices are emailed."}</Tr>{" "}<Link href="/me" className="font-semibold underline"><Tr>{"Resend the link from your profile"}</Tr></Link>.</p>
        </div>
      )}

      <section aria-labelledby="cat-h" className="overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
        <h2 id="cat-h" className="sr-only"><Tr>{"Categories and channels"}</Tr></h2>
        <div className="grid grid-cols-[1fr_repeat(3,64px)] items-center gap-2 border-b border-white/10 px-5 py-3 text-xs font-semibold tracking-wide text-ink-400 uppercase">
          <span><Tr>{"What"}</Tr></span>
          {initial.channels.map((c) => (
            <span key={c.key} className="flex flex-col items-center gap-0.5 text-center" title={c.note}>
              {c.key === "email" ? <Mail className="size-4" aria-hidden /> : c.key === "push" ? <Smartphone className="size-4" aria-hidden /> : <span className="size-4" />}
              <Tr>{String(c.label ?? "")}</Tr>
            </span>
          ))}
        </div>
        <ul className="divide-y divide-white/5">
          {initial.categories.map((cat) => (
            <li key={cat.key} className="grid grid-cols-[1fr_repeat(3,64px)] items-center gap-2 px-5 py-4">
              <div>
                <p className="font-semibold"><Tr>{String(cat.label ?? "")}</Tr>{cat.marketing && <span className="ms-2 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-ink-300"><Tr>{"Marketing"}</Tr></span>}</p>
                <p className="text-sm text-ink-400"><bdi>{cat.description}</bdi></p>
              </div>
              {(["in_app", "email"] as const).map((ch) => {
                const locked = cat.locked.includes(ch);
                return (
                  <span key={ch} className="flex justify-center" title={tr(locked ? "Always on" : undefined)}>
                    {locked ? <span className="flex items-center gap-1 text-xs text-ink-400"><Lock className="size-3.5" aria-hidden /><span className="sr-only"><Tr>{String(cat.label ?? "")}</Tr> <Tr>{ch === "in_app" ? "in VYBE" : "email"}</Tr>: </span><Tr>{"Always"}</Tr></span>
                      : <Toggle label={`${cat.label} — ${ch === "in_app" ? "in VYBE" : "email"}`} checked={p.channels[cat.key]![ch]} onChange={(v) => setChannel(cat.key, ch, v)} />}
                  </span>
                );
              })}
              <span className="text-center text-xs text-ink-500"><Tr>{"Soon"}</Tr></span>
            </li>
          ))}
        </ul>
        <p className="border-t border-white/10 px-5 py-3 text-xs text-ink-500"><Tr>{"Push notifications arrive with the mobile app."}</Tr></p>
      </section>

      <section aria-labelledby="qh-h" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="qh-h" className="flex items-center gap-2 font-display text-lg font-semibold"><Clock3 className="size-5 text-volt-400" aria-hidden /><Tr>{"Quiet hours"}</Tr></h2>
            <p className="mt-1 text-sm text-ink-400"><Tr>{"We hold emails until quiet hours end. In-app notifications still arrive, silently. Security notices are never delayed."}</Tr></p>
          </div>
          <Toggle label={tr("Quiet hours")} checked={p.quietHours.enabled} onChange={(v) => void save({ quietHours: { ...p.quietHours, enabled: v } })} />
        </div>
        <div className={clsx("mt-4 grid gap-3 sm:grid-cols-3", !p.quietHours.enabled && "pointer-events-none opacity-50")}>
          <label className="text-sm"><Tr>{"From"}</Tr><input type="time" value={p.quietHours.start} onChange={(e) => void save({ quietHours: { ...p.quietHours, start: e.target.value } })} className="mt-1 block h-10 w-full rounded-xl bg-white/[0.04] px-3 ring-1 ring-white/10" /></label>
          <label className="text-sm"><Tr>{"Until"}</Tr><input type="time" value={p.quietHours.end} onChange={(e) => void save({ quietHours: { ...p.quietHours, end: e.target.value } })} className="mt-1 block h-10 w-full rounded-xl bg-white/[0.04] px-3 ring-1 ring-white/10" /></label>
          <label className="text-sm"><Tr>{"Time zone"}</Tr><Select className="mt-1" value={p.quietHours.timezone} onChange={(e) => void save({ quietHours: { ...p.quietHours, timezone: e.target.value } })}>
              {[...new Set(["UTC", p.quietHours.timezone, ...zones])].map((z) => <option key={z} value={z}>{z}</option>)}
            </Select>
          </label>
        </div>
        {p.quietHours.timezone === "UTC" && (
          <Button size="sm" variant="ghost" className="mt-2 text-ink-300" onClick={() => void save({ quietHours: { ...p.quietHours, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }, "Time zone set")}><Tr>{"Use my time zone ("}</Tr>{Intl.DateTimeFormat().resolvedOptions().timeZone})</Button>
        )}
      </section>

      <section aria-labelledby="mk-h" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="mk-h" className="font-display text-lg font-semibold"><Tr>{"Business updates"}</Tr></h2>
        <p className="mt-1 text-sm text-ink-400"><Tr>{"Businesses can only send updates to people who tapped “Get updates” on their profile — never to all followers, and never to anyone under 18."}</Tr></p>
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm"><span className="font-semibold"><Tr>{"Marketing emails"}</Tr></span><span className="block text-ink-400"><Tr>{"Allow business updates by email (they also need email switched on above)."}</Tr></span></span>
            <Toggle label={tr("Marketing emails")} checked={marketing} onChange={(v) => { setMarketing(v); void save({ marketingEmail: v }, v ? "Marketing emails allowed" : "Marketing emails off"); }} />
          </div>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span><span className="font-semibold"><Tr>{"Most updates per week"}</Tr></span><span className="block text-ink-400"><Tr>{"Across all businesses. Each business can also send you at most 2 a week."}</Tr></span></span>
            <Select className="w-28" value={String(p.maxAnnouncementsPerWeek)} onChange={(e) => void save({ maxAnnouncementsPerWeek: Number(e.target.value) })}>
              {[0, 1, 3, 5, 7, 14].map((n) => <option key={n} value={n}>{n === 0 ? "None" : n}</option>)}
            </Select>
          </label>
        </div>
        <h3 className="mt-6 text-sm font-semibold text-ink-300"><Tr>{"Your subscriptions"}</Tr></h3>
        {subs.length === 0 ? <p className="mt-2 text-sm text-ink-500"><Tr>{"You haven't subscribed to any business yet."}</Tr></p> : (
          <ul className="mt-2 divide-y divide-white/5">
            {subs.map((s) => (
              <li key={s.businessId} className="flex items-center gap-3 py-3">
                <Avatar name={s.name} src={s.logoUrl} size={32} square />
                <Link href={`/b/${s.slug}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"><bdi>{s.name}</bdi></Link>
                <Toggle label={`Updates from ${s.name}`} checked={s.status === "subscribed"} onChange={async (v) => {
                  try {
                    await api(`/businesses/${s.businessId}/subscription`, { method: "PUT", body: { subscribed: v } });
                    setSubs((list) => list.map((x) => (x.businessId === s.businessId ? { ...x, status: v ? "subscribed" : "unsubscribed" } : x)));
                  } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); }
                }} />
              </li>
            ))}
          </ul>
        )}
        {blocked.length > 0 && (
          <>
            <h3 className="mt-6 text-sm font-semibold text-ink-300"><Tr>{"Blocked businesses"}</Tr></h3>
            <ul className="mt-2 divide-y divide-white/5">
              {blocked.map((b) => (
                <li key={b.id} className="flex items-center justify-between py-3 text-sm">
                  <Link href={`/b/${b.slug}`} className="hover:underline"><bdi>{b.name}</bdi></Link>
                  <Button size="sm" variant="ghost" className="text-ink-200" onClick={async () => { await api(`/businesses/${b.id}/block`, { method: "DELETE" }); setBlocked((l) => l.filter((x) => x.id !== b.id)); router.refresh(); }}><Tr>{"Unblock"}</Tr></Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="log-h" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="log-h" className="font-display text-lg font-semibold"><Tr>{"Recent emails"}</Tr></h2>
        <p className="mt-1 text-sm text-ink-400"><Tr>{"What we emailed you, or held back and why."}</Tr></p>
        {log.length === 0 ? <p className="mt-3 text-sm text-ink-500"><Tr>{"Nothing yet."}</Tr></p> : (
          <ul className="mt-3 divide-y divide-white/5 text-sm">
            {log.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="min-w-0 flex-1 truncate"><bdi><Tr>{String(d.title ?? "")}</Tr></bdi></span>
                <span className={clsx("text-xs", d.status === "sent" ? "text-success-500" : d.status === "failed" ? "text-danger-500" : "text-ink-400")}>
                  <Tr>{d.status === "sent" ? <><Tr>{"Sent"}</Tr>{" "}<LocalTime iso={d.sentAt!} style="relative" /></> : d.status === "queued" ? <><Tr>{"Scheduled"}</Tr>{d.scheduledFor && <> · <LocalTime iso={d.scheduledFor} /></>}{d.reason && ` · ${REASON[d.reason] ?? d.reason}`}</> : d.status === "failed" ? "Couldn't deliver" : `Not sent · ${REASON[d.reason ?? ""] ?? d.reason}`}</Tr>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

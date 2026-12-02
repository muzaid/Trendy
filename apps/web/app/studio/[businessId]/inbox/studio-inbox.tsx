"use client";

import clsx from "clsx";
import { AlertOctagon, Ban, CheckCircle2, MessageSquareReply, RotateCcw, Tag, Timer, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Thread, type ThreadData } from "@/components/inbox/thread";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface InboxList {
  counts: Record<string, number>;
  metrics: { medianFirstResponseMinutes: number | null; answered30d: number; awaitingReply: number };
  team: { userId: string; name: string }[];
  data: { id: string; status: string; subject: string | null; labels: string[]; assignedTo: string | null; escalated: boolean; lastMessageAt: string; unread: boolean; customer: { displayName: string; handle: string }; preview: { body: string; side: string } | null }[];
}

const VIEWS = [
  { key: "requests", label: "New" }, { key: "open", label: "Open" }, { key: "mine", label: "Assigned to me" },
  { key: "escalated", label: "Escalated" }, { key: "closed", label: "Closed" }, { key: "blocked", label: "Blocked" },
] as const;

const fmtMinutes = (m: number | null) => m == null ? "—" : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;

export function StudioInbox({ businessId, view, list, thread, savedReplies, meId }: {
  businessId: string; view: string; list: InboxList; thread: ThreadData | null; savedReplies: { id: string; title: string; body: string }[]; meId: string;
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [replies, setReplies] = useState(savedReplies);
  const [manageReplies, setManageReplies] = useState(false);
  const [escalate, setEscalate] = useState(false);
  const [note, setNote] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const base = `/studio/${businessId}/inbox`;
  const c = thread?.conversation;

  /** Keep the open conversation selected, following it into the view that matches its new status. */
  async function follow(id: string) {
    const d = await api<ThreadData>(`/conversations/${id}`);
    const v = d.conversation.status === "request" ? "requests" : d.conversation.status;
    router.replace(`${base}?view=${v}&c=${id}`, { scroll: false });
    router.refresh();
  }
  async function patch(body: Record<string, unknown>, ok: string) {
    try { await api(`/conversations/${c!.id}`, { method: "PATCH", body }); toast("success", ok); await follow(c!.id); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); }
  }
  async function post(path: string, body: unknown, ok: string) {
    try { await api(`/conversations/${c!.id}/${path}`, { method: "POST", body }); toast("success", ok); await follow(c!.id); return true; }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); return false; }
  }

  return (
    <div className="space-y-6">
      <section aria-label={tr("Inbox health")} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat icon={<MessageSquareReply className="size-4" aria-hidden />} label={tr("Waiting for a first reply")} value={String(list.metrics.awaitingReply)} warn={list.metrics.awaitingReply > 0} />
        <Stat icon={<Timer className="size-4" aria-hidden />} label={tr("Median first response (30 days)")} value={fmtMinutes(list.metrics.medianFirstResponseMinutes)} hint={tr(list.metrics.medianFirstResponseMinutes == null ? "Shown after 3 answered conversations" : `${list.metrics.answered30d} answered`)} />
        <Stat icon={<AlertOctagon className="size-4" aria-hidden />} label={tr("Escalated")} value={String(list.counts.escalated ?? 0)} />
      </section>

      {/* Views are links (each is its own URL), so this is navigation with aria-current rather than ARIA tabs. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <nav aria-label={tr("Inbox views")} className="flex flex-wrap gap-1.5">
        {VIEWS.map((v) => (
          <Link scroll={false} key={v.key} href={`${base}?view=${v.key}`} aria-current={view === v.key ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === v.key ? "bg-ink-950 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50")}>
            <Tr>{String(v.label ?? "")}</Tr> <span className="tabular-nums opacity-70">{list.counts[v.key] ?? 0}</span>
          </Link>
        ))}
        </nav>
        <Button size="sm" variant="outline-light" className="ms-auto" onClick={() => setManageReplies(true)}><Tr>{"Saved replies ("}</Tr>{replies.length})</Button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_1fr]">
        <Panel className="!p-0 overflow-hidden">
          {list.data.length === 0 ? (
            <EmptyState className="m-4" icon={<CheckCircle2 className="size-6" aria-hidden />} title={tr("Nothing here")}><Tr>{view === "requests" ? "No new conversations." : "No conversations in this view."}</Tr></EmptyState>
          ) : (
            <ul className="max-h-[40dvh] divide-y divide-ink-100 overflow-y-auto xl:max-h-[70dvh]">
              {list.data.map((x) => (
                <li key={x.id}>
                  <Link href={`${base}?view=${view}&c=${x.id}`} className={clsx("block px-4 py-3 hover:bg-ink-50", c?.id === x.id && "bg-volt-400/15", x.unread && "font-semibold")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm text-ink-900">{x.customer.displayName}</span>
                      <span className="shrink-0 text-xs font-normal text-ink-400"><LocalTime iso={x.lastMessageAt} style="relative" /></span>
                    </span>
                    <span className="block truncate text-sm font-normal text-ink-500">{x.preview ? `${x.preview.side === "business" ? "You: " : ""}${x.preview.body}` : ""}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {x.unread && <Badge tone="info"><Tr>{"Unread"}</Tr></Badge>}
                      {x.escalated && <Badge tone="danger"><Tr>{"Escalated"}</Tr></Badge>}
                      {x.assignedTo && <Badge><Tr>{x.assignedTo === meId ? "You" : list.team.find((t) => t.userId === x.assignedTo)?.name ?? "Assigned"}</Tr></Badge>}
                      {x.labels.filter((l) => l !== "escalated").map((l) => <Badge key={l}>{l}</Badge>)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {thread && c ? (
          <Panel className="!p-0 flex h-[70dvh] flex-col overflow-hidden">
            <header className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink-950">{c.customer?.displayName} <span className="font-normal text-ink-400">@{c.customer?.handle}</span></p>
                <p className="text-xs text-ink-500"><Tr>{"Started"}</Tr>{" "}<LocalTime iso={c.createdAt} /> · <Tr>{c.status === "request" ? "awaiting first reply" : c.status}</Tr></p>
              </div>
              <label className="flex items-center gap-1 text-xs text-ink-500"><UserRound className="size-3.5" aria-hidden />
                <Select tone="light" className="!h-8 w-40 text-xs" value={c.assignedTo ?? ""} aria-label={tr("Assign to")} onChange={(e) => void patch({ assignedTo: e.target.value || null }, "Assignment updated")}>
                  <option value="">{tr("Unassigned")}</option>
                  {list.team.map((t) => <option key={t.userId} value={t.userId}>{t.userId === meId ? `${t.name} (you)` : t.name}</option>)}
                </Select>
              </label>
              {c.status !== "blocked" && (c.status === "closed"
                ? <Button size="sm" variant="outline-light" icon={<RotateCcw className="size-4" aria-hidden />} onClick={() => void patch({ status: "open" }, "Reopened")}><Tr>{"Reopen"}</Tr></Button>
                : <Button size="sm" variant="outline-light" icon={<CheckCircle2 className="size-4" aria-hidden />} onClick={() => void patch({ status: "closed" }, "Closed")}><Tr>{"Close"}</Tr></Button>)}
              {!c.escalatedAt && c.status !== "blocked" && <Button size="sm" variant="outline-light" icon={<AlertOctagon className="size-4" aria-hidden />} onClick={() => setEscalate(true)}><Tr>{"Escalate"}</Tr></Button>}
              <Button size="sm" variant="ghost" className="text-ink-500" icon={<Ban className="size-4" aria-hidden />}
                onClick={() => void post(c.status === "blocked" ? "unblock" : "block", {}, c.status === "blocked" ? "Customer unblocked" : "Customer blocked — they can't message you")}>
                <Tr>{c.status === "blocked" ? "Unblock" : "Block"}</Tr>
              </Button>
            </header>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-100 px-4 py-2">
              <Tag className="size-3.5 text-ink-400" aria-hidden />
              {c.labels.map((l) => (
                <button key={l} onClick={() => void patch({ labels: c.labels.filter((x) => x !== l) }, "Label removed")} className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-700 hover:bg-danger-50 hover:text-danger-500" aria-label={`Remove label ${l}`}>{l} ×</button>
              ))}
              <form onSubmit={(e) => { e.preventDefault(); if (labelInput.trim()) { void patch({ labels: [...c.labels, labelInput.trim()] }, "Label added"); setLabelInput(""); } }}>
                <Input tone="light" value={labelInput} onChange={(e) => setLabelInput(e.target.value)} placeholder={tr("Add label")} aria-label={tr("Add label")} maxLength={24} className="!h-7 w-28 text-xs" />
              </form>
            </div>
            <Thread key={c.id} id={c.id} initial={thread} tone="light" onChange={(d) => { const v = d.conversation.status === "request" ? "requests" : d.conversation.status; if (v !== view) router.replace(`${base}?view=${v}&c=${d.conversation.id}`, { scroll: false }); router.refresh(); }}
              composerExtra={(insert) => replies.length ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {replies.map((r) => <button type="button" key={r.id} onClick={() => insert(r.body)} className="rounded-full bg-ink-50 px-2.5 py-1 text-xs font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-100"><Tr>{String(r.title ?? "")}</Tr></button>)}
                </div>
              ) : null} />
          </Panel>
        ) : (
          <Panel><p className="py-16 text-center text-sm text-ink-500"><Tr>{"Select a conversation."}</Tr></p></Panel>
        )}
      </div>

      <Dialog open={escalate} onClose={() => setEscalate(false)} title={tr("Escalate to owners & admins")} tone="light">
        <div className="space-y-3 p-5">
          <p className="text-sm text-ink-500"><Tr>{"Use for refunds, legal threats, safety concerns or anything you can't resolve. Owners and admins are notified."}</Tr></p>
          <Textarea tone="light" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("What needs attention?")} aria-label={tr("Escalation note")} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEscalate(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button disabled={note.trim().length < 5} onClick={async () => { if (await post("escalate", { note }, "Escalated")) { setEscalate(false); setNote(""); } }}><Tr>{"Escalate"}</Tr></Button>
          </div>
        </div>
      </Dialog>

      <SavedReplies open={manageReplies} onClose={() => setManageReplies(false)} businessId={businessId} replies={replies} setReplies={setReplies} />
    </div>
  );
}

function Stat({ icon, label, value, hint, warn }: { icon: React.ReactNode; label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink-100">
      <p className="flex items-center gap-1.5 text-sm text-ink-500">{icon}{label}</p>
      <p className={clsx("mt-1 font-display text-3xl font-bold tabular-nums", warn ? "text-warning-500" : "text-ink-950")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-400"><Tr>{hint}</Tr></p>}
    </div>
  );
}

function SavedReplies({ open, onClose, businessId, replies, setReplies }: { open: boolean; onClose: () => void; businessId: string; replies: { id: string; title: string; body: string }[]; setReplies: (r: { id: string; title: string; body: string }[]) => void }) {
  const tr = useTr();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <Dialog open={open} onClose={onClose} title={tr("Saved replies")} tone="light" variant="sheet">
      <div className="space-y-5 p-5">
        <ul className="space-y-3">
          {replies.map((r) => (
            <li key={r.id} className="rounded-2xl p-3 ring-1 ring-ink-100">
              <div className="flex items-center justify-between gap-2"><p className="font-semibold text-ink-900"><Tr>{String(r.title ?? "")}</Tr></p>
                <Button size="sm" variant="ghost" className="text-danger-500" onClick={async () => { await api(`/saved-replies/${r.id}`, { method: "DELETE" }); setReplies(replies.filter((x) => x.id !== r.id)); }}><Tr>{"Delete"}</Tr></Button>
              </div>
              <p className="mt-1 text-sm whitespace-pre-wrap text-ink-600">{r.body}</p>
            </li>
          ))}
          {replies.length === 0 && <p className="text-sm text-ink-500"><Tr>{"No saved replies yet."}</Tr></p>}
        </ul>
        <form className="space-y-2 rounded-2xl bg-ink-50 p-3" onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api<{ reply: { id: string; title: string; body: string } }>(`/businesses/${businessId}/saved-replies`, { method: "POST", body: { title, body } });
            setReplies([...replies, r.reply]); setTitle(""); setBody("");
          } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't save"); }
        }}>
          <p className="text-sm font-semibold text-ink-900"><Tr>{"New saved reply"}</Tr></p>
          <Input tone="light" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Title (e.g. Delivery times)")} aria-label={tr("Title")} maxLength={60} />
          <Textarea tone="light" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={tr("Reply text")} aria-label={tr("Reply text")} />
          <Button type="submit" size="sm" disabled={title.trim().length < 2 || body.trim().length < 2}><Tr>{"Save reply"}</Tr></Button>
        </form>
      </div>
    </Dialog>
  );
}

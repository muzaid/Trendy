"use client";

import clsx from "clsx";
import { Clock3, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface ThreadMessage { id: string; side: "user" | "business"; body: string; status: "visible" | "held"; createdAt: string; isYours: boolean }
export interface ThreadData {
  conversation: {
    id: string; status: string; subject: string | null; labels: string[]; assignedTo: string | null; escalatedAt: string | null; firstResponseAt: string | null; createdAt: string;
    business: { id: string; name: string; slug: string; logoUrl: string | null };
    customer: { displayName: string; handle: string } | null;
    youBlocked: boolean; canSend: boolean; waitingForReply: boolean;
  };
  side: "user" | "business";
  messages: ThreadMessage[];
}

/** Conversation view + composer. Polls gently for new messages while open (real-time delivery is a later upgrade). */
export function Thread({ id, initial, tone = "dark", composerExtra, onChange }: {
  id: string; initial: ThreadData; tone?: "dark" | "light"; composerExtra?: (insert: (text: string) => void) => ReactNode; onChange?: (d: ThreadData) => void;
}) {
  const tr = useTr();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const dark = tone === "dark";

  const refresh = useCallback(async () => {
    const d = await api<ThreadData>(`/conversations/${id}`);
    setData(d);
    onChange?.(d);
  }, [id, onChange]);

  useEffect(() => { setData(initial); }, [initial]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void refresh().catch(() => {}); }, 15_000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [data.messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const r = await api<{ held: boolean }>(`/conversations/${id}/messages`, { method: "POST", body: { body } });
      if (r.held) toast("success", tr("Sent — it will be delivered after a quick review."));
      setBody("");
      await refresh();
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't send"); } finally { setSending(false); }
  }

  const c = data.conversation;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {data.messages.map((m) => {
          const mine = m.isYours || (data.side === "business" && m.side === "business");
          return (
            <div key={m.id} className={clsx("flex", mine ? "justify-end" : "justify-start")}>
              <div className={clsx("max-w-[78%] rounded-2xl px-4 py-2.5 text-sm",
                mine ? (dark ? "bg-volt-400 text-ink-950" : "bg-ink-950 text-white") : dark ? "bg-white/[0.06] text-ink-100" : "bg-ink-50 text-ink-900 ring-1 ring-ink-100",
                m.status === "held" && "opacity-70")}>
                <p className="break-words whitespace-pre-wrap"><bdi>{m.body}</bdi></p>
                <p className={clsx("mt-1 text-[11px]", mine ? "opacity-70" : dark ? "text-ink-400" : "text-ink-500")}>
                  {m.status === "held" ? <span className="inline-flex items-center gap-1"><Clock3 className="size-3" aria-hidden /><Tr>{"Under review · only you can see this"}</Tr></span> : <LocalTime iso={m.createdAt} style="relative" />}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {c.canSend ? (
        <form onSubmit={send} className={clsx("border-t p-3", dark ? "border-white/10" : "border-ink-100")}>
          {composerExtra?.((text) => setBody((b) => (b ? `${b}\n${text}` : text)))}
          <div className="flex items-end gap-2">
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={2000} aria-label={tr("Write a message")} placeholder={tr("Write a message…")}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }}
              className={clsx("min-h-[44px] flex-1 resize-none rounded-2xl p-3 text-sm focus:ring-2 focus:outline-none", dark ? "bg-white/[0.04] ring-1 ring-white/10 focus:ring-volt-400" : "bg-white ring-1 ring-ink-200 focus:ring-ink-900")} />
            <Button type="submit" loading={sending} disabled={!body.trim()} icon={<Send className="size-4" aria-hidden />} aria-label={tr("Send")}><Tr>{"Send"}</Tr></Button>
          </div>
        </form>
      ) : (
        <p className={clsx("border-t p-4 text-center text-sm", dark ? "border-white/10 text-ink-400" : "border-ink-100 text-ink-500")}>
          <Tr>{c.waitingForReply ? `You've sent several messages — wait for ${c.business.name} to reply before sending more.` : c.status === "blocked" || c.youBlocked ? "This conversation is blocked." : "You can't reply here."}</Tr>
        </p>
      )}
    </div>
  );
}

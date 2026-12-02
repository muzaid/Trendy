"use client";

import { commentSchema } from "@vybe/domain";
import { Flag, MessageCircle, RefreshCw, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { CommentDto } from "@/lib/types";
import { useAuthGate } from "./auth-gate";
import { ReportDialog } from "./report-dialog";
import { LocalTime } from "@/components/ui/local-time";
import { Tr } from "@/components/i18n/tr";
import { TranslateToggle } from "@/components/i18n/translate";
import { useTr } from "@/components/i18n/provider";

export function CommentsPanel({ videoId, onCountChange }: { videoId: string; onCountChange?: (delta: number) => void }) {
  const tr = useTr();
  const toast = useToast();
  const gate = useAuthGate();
  const [items, setItems] = useState<CommentDto[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<CommentDto | null>(null);
  const [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);

  const load = useCallback(async (after?: string) => {
    setError(null);
    try {
      const res = await api<{ data: CommentDto[]; nextCursor: string | null }>(`/videos/${videoId}/comments${after ? `?cursor=${after}` : ""}`);
      setItems((prev) => (after && prev ? [...prev, ...res.data] : res.data));
      setCursor(res.nextCursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load comments");
    }
  }, [videoId]);

  useEffect(() => { void load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!gate.require(tr("Log in to join the conversation"))) return;
    const parsed = commentSchema.safeParse({ body, parentId: replyTo?.id });
    if (!parsed.success) { toast("error", parsed.error.issues[0]!.message); return; }
    setSending(true);
    try {
      const res = await api<{ comment: CommentDto & { status: string }; notice?: string }>(`/videos/${videoId}/comments`, { method: "POST", body: parsed.data });
      if (res.notice) toast("success", res.notice);
      else {
        setItems((prev) => {
          const list = prev ?? [];
          if (replyTo) return list.map((c) => (c.id === replyTo.id ? { ...c, replies: [...c.replies, res.comment] } : c));
          return [res.comment, ...list];
        });
        onCountChange?.(1);
      }
      setBody("");
      setReplyTo(null);
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Couldn't post your comment");
    } finally {
      setSending(false);
    }
  }

  async function remove(c: CommentDto) {
    try {
      await api(`/comments/${c.id}`, { method: "DELETE" });
      setItems((prev) => (prev ?? []).filter((x) => x.id !== c.id).map((x) => ({ ...x, replies: x.replies.filter((r) => r.id !== c.id) })));
      onCountChange?.(-1);
      toast("success", tr("Comment deleted"));
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Couldn't delete");
    }
  }

  const row = (c: CommentDto, isReply = false) => (
    <li key={c.id} className={isReply ? "mt-3 ms-11" : ""}>
      <div className="flex gap-3">
        <Avatar name={c.author.displayName} src={c.author.avatarUrl} size={isReply ? 28 : 36} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px]"><span className="font-semibold"><bdi>{c.author.displayName}</bdi></span> <span className="text-ink-400">· <LocalTime iso={c.createdAt} style="relative" /></span></p>
          <p className="mt-0.5 text-sm leading-relaxed break-words whitespace-pre-line text-ink-100"><bdi>{c.body}</bdi></p>
          {!c.isYours && <TranslateToggle sourceType="comment" sourceId={c.id} className="mt-1" />}
          <div className="mt-1.5 flex items-center gap-4 text-xs font-medium text-ink-400">
            {!isReply && <button className="hover:text-white" onClick={() => { if (gate.require(tr("Log in to reply"))) setReplyTo(c); }}><Tr>{"Reply"}</Tr></button>}
            {c.isYours ? (
              <button className="flex items-center gap-1 hover:text-danger-500" onClick={() => remove(c)}><Trash2 className="size-3.5" aria-hidden /><Tr>{"Delete"}</Tr></button>
            ) : (
              <button className="flex items-center gap-1 hover:text-white" onClick={() => { if (gate.require(tr("Log in to report content"))) setReporting(c.id); }}><Flag className="size-3.5" aria-hidden /><Tr>{"Report"}</Tr></button>
            )}
          </div>
        </div>
      </div>
      {c.replies.length > 0 && <ul>{c.replies.map((r) => row(r, true))}</ul>}
    </li>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {error ? (
          <div className="py-10 text-center text-sm text-ink-300">
            <p>{error}</p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => load()} icon={<RefreshCw className="size-4" aria-hidden />}><Tr>{"Retry"}</Tr></Button>
          </div>
        ) : items === null ? (
          <div className="grid place-items-center py-14 text-ink-400"><Spinner className="size-6" /></div>
        ) : items.length === 0 ? (
          <EmptyState tone="dark" icon={<MessageCircle className="size-6" aria-hidden />} title={tr("No comments yet")}><Tr>{"Start the conversation."}</Tr></EmptyState>
        ) : (
          <>
            <ul className="space-y-5">{items.map((c) => row(c))}</ul>
            {cursor && (
              <div className="mt-5 text-center">
                <Button variant="secondary" size="sm" loading={loadingMore} onClick={async () => { setLoadingMore(true); await load(cursor); setLoadingMore(false); }}><Tr>{"Load more"}</Tr></Button>
              </div>
            )}
          </>
        )}
      </div>
      <form onSubmit={submit} className="border-t border-white/10 p-3">
        {replyTo && (
          <p className="mb-2 flex items-center justify-between px-2 text-xs text-ink-300"><Tr>{"Replying to"}</Tr>{" "}<bdi>{replyTo.author.displayName}</bdi>
            <button type="button" className="font-semibold text-ink-100 hover:underline" onClick={() => setReplyTo(null)}><Tr>{"Cancel"}</Tr></button>
          </p>
        )}
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor={`c-${videoId}`}><Tr>{"Add a comment"}</Tr></label>
          <input
            id={`c-${videoId}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={500}
            placeholder={tr(gate.signedIn ? "Add a comment…" : "Log in to comment")}
            onFocus={() => gate.require(tr("Log in to join the conversation"))}
            className="h-11 flex-1 rounded-full bg-white/5 px-4 text-sm ring-1 ring-white/10 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-volt-400"
          />
          <Button type="submit" size="sm" className="size-11 !px-0" loading={sending} disabled={!body.trim()} aria-label={tr("Post comment")}>
            {!sending && <Send className="size-4" aria-hidden />}
          </Button>
        </div>
      </form>
      {reporting && <ReportDialog open onClose={() => setReporting(null)} targetType="comment" targetId={reporting} />}
    </div>
  );
}

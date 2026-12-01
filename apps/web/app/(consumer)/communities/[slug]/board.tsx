"use client";

import clsx from "clsx";
import { EyeOff, Flag, MessageSquare, RotateCcw, Shield, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Checkbox, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { useAuthGate } from "@/components/video/auth-gate";
import { ReportDialog } from "@/components/video/report-dialog";
import { api, ApiError } from "@/lib/api";
import type { CommunityDetail, CommunityPost } from "@/lib/x4-types";

interface Member { userId: string; handle: string; displayName: string; role: string; joinedAt: string; mutedUntil: string | null; banned: boolean }

export function CommunityBoard({ detail, initial, nextBefore }: { detail: CommunityDetail; initial: CommunityPost[]; nextBefore: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const gate = useAuthGate();
  const v = detail.viewer;
  const cid = detail.community.id;
  const [posts, setPosts] = useState(initial);
  const [more, setMore] = useState(nextBefore);
  const [joinOpen, setJoinOpen] = useState(false);
  const [accept, setAccept] = useState(false);
  const [body, setBody] = useState("");
  const [asBusiness, setAsBusiness] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [moderating, setModerating] = useState<{ post: CommunityPost; action: "hide" | "remove" | "restore" } | null>(null);
  const [modReason, setModReason] = useState("");
  const [members, setMembers] = useState<{ data: Member[]; canManageRoles: boolean } | null>(null);
  const canPost = !!v && (v.joined || v.role === "team") && detail.community.status === "active";

  async function refresh() {
    const r = await api<{ data: CommunityPost[]; nextBefore: string | null }>(`/communities/${cid}/posts`);
    setPosts(r.data);
    setMore(r.nextBefore);
  }
  async function run(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key);
    try { await fn(); if (ok) toast("success", ok); return true; } catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); return false; } finally { setBusy(null); }
  }

  async function loadMembers() {
    await run("members", async () => setMembers(await api(`/communities/${cid}/members`)));
  }
  async function memberAction(m: Member, action: string, hours?: number) {
    if (await run(`m${m.userId}`, () => api(`/communities/${cid}/members/${m.userId}`, { method: "POST", body: { action, hours } }), "Saved")) await loadMembers();
  }

  return (
    <div className="mt-6">
      {!v ? (
        <Button onClick={() => gate.require("Log in to join this community")}>Join community</Button>
      ) : v.banned ? (
        <Alert kind="danger">You&apos;ve been removed from this community.</Alert>
      ) : !v.joined && v.role !== "team" ? (
        <Button onClick={() => setJoinOpen(true)} disabled={detail.community.status !== "active"}>Join community</Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={v.role === "team" ? "info" : v.role === "moderator" ? "success" : "neutral"}>{v.role === "team" ? "Business team" : v.role === "moderator" ? "Moderator" : "Member"}</Badge>
          {v.canModerate && <Button size="sm" variant="ghost" icon={<Users className="size-4" aria-hidden />} loading={busy === "members"} onClick={() => void loadMembers()}>Members</Button>}
          {v.joined && v.role !== "team" && <Button size="sm" variant="ghost" className="text-ink-300" onClick={() => void run("leave", async () => { await api(`/communities/${cid}/leave`, { method: "POST" }); router.refresh(); }, "You left the community")}>Leave</Button>}
        </div>
      )}
      {v?.mutedUntil && <Alert kind="warning" className="mt-3">A moderator muted you until <LocalTime iso={v.mutedUntil} />.</Alert>}

      {canPost && !v?.mutedUntil && (
        <form className="mt-5 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10" onSubmit={async (e) => {
          e.preventDefault();
          if (await run("post", () => api(`/communities/${cid}/posts`, { method: "POST", body: { body, asBusiness } }), "Posted")) { setBody(""); await refresh(); }
        }}>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={detail.limits.maxBody} aria-label="Write a post" placeholder="Share something with the community" className="min-h-24" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            {v?.canPostAsBusiness ? <Checkbox checked={asBusiness} onChange={(e) => setAsBusiness(e.target.checked)} label={`Post as ${detail.business.name}`} /> : <span className="text-xs text-ink-400">{body.length}/{detail.limits.maxBody}</span>}
            <Button type="submit" size="sm" loading={busy === "post"} disabled={body.trim().length < 2}>Post</Button>
          </div>
        </form>
      )}

      <ul className="mt-6 space-y-4">
        {posts.length === 0 && <EmptyState tone="dark" icon={<MessageSquare className="size-6" aria-hidden />} title="No posts yet">{canPost ? "Start the conversation." : "Join to start the conversation."}</EmptyState>}
        {posts.map((p) => (
          <li key={p.id} className="rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
            <PostView p={p} v={v} onReport={() => setReporting(p.id)} onModerate={(action) => { setModerating({ post: p, action }); setModReason(""); }}
              onDelete={() => void run(`d${p.id}`, async () => { await api(`/community-posts/${p.id}/delete`, { method: "POST" }); await refresh(); }, "Deleted")} />
            {(p.replies?.length ?? 0) > 0 && (
              <ul className="mt-3 space-y-3 border-s border-white/10 ps-4">
                {p.replies!.map((r) => (
                  <li key={r.id}><PostView p={r} v={v} small onReport={() => setReporting(r.id)} onModerate={(action) => { setModerating({ post: r, action }); setModReason(""); }}
                    onDelete={() => void run(`d${r.id}`, async () => { await api(`/community-posts/${r.id}/delete`, { method: "POST" }); await refresh(); }, "Deleted")} /></li>
                ))}
              </ul>
            )}
            {canPost && !v?.mutedUntil && p.status === "visible" && (replyTo === p.id ? (
              <form className="mt-3 flex gap-2" onSubmit={async (e) => {
                e.preventDefault();
                if (await run(`r${p.id}`, () => api(`/communities/${cid}/posts`, { method: "POST", body: { body: reply, parentId: p.id, asBusiness } }))) { setReply(""); setReplyTo(null); await refresh(); }
              }}>
                <Textarea value={reply} onChange={(e) => setReply(e.target.value)} maxLength={detail.limits.maxBody} aria-label="Write a reply" className="min-h-12 flex-1" />
                <Button type="submit" size="sm" loading={busy === `r${p.id}`} disabled={reply.trim().length < 2}>Reply</Button>
              </form>
            ) : <Button size="sm" variant="ghost" className="mt-2 text-ink-300" onClick={() => { setReplyTo(p.id); setReply(""); }}>Reply</Button>)}
          </li>
        ))}
      </ul>
      {more && <Button variant="secondary" className="mt-4" loading={busy === "more"} onClick={() => void run("more", async () => {
        const r = await api<{ data: CommunityPost[]; nextBefore: string | null }>(`/communities/${cid}/posts?before=${encodeURIComponent(more)}`);
        setPosts((s) => [...s, ...r.data]); setMore(r.nextBefore);
      })}>Load older posts</Button>}

      <Dialog open={joinOpen} onClose={() => setJoinOpen(false)} title={`Join ${detail.community.name}`}>
        <div className="space-y-4 p-5">
          <p className="whitespace-pre-line rounded-2xl bg-white/[0.04] p-4 text-sm text-ink-200">{detail.community.rules}</p>
          <Checkbox checked={accept} onChange={(e) => setAccept(e.target.checked)} label="I'll follow these rules and VYBE's community guidelines." />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setJoinOpen(false)}>Cancel</Button>
            <Button disabled={!accept} loading={busy === "join"} onClick={() => void run("join", async () => { await api(`/communities/${cid}/join`, { method: "POST", body: { acceptRules: true } }); setJoinOpen(false); router.refresh(); }, "Welcome!")}>Join</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!moderating} onClose={() => setModerating(null)} title={moderating?.action === "restore" ? "Restore post" : moderating?.action === "hide" ? "Hide post" : "Remove post"}>
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-300">{moderating?.action === "restore" ? "The post becomes visible again." : "The author sees your reason. Hidden posts stay visible to moderators; removed posts don't."}</p>
          <Textarea value={modReason} onChange={(e) => setModReason(e.target.value)} maxLength={300} aria-label="Reason" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModerating(null)}>Cancel</Button>
            <Button disabled={modReason.trim().length < 5} loading={busy === "mod"} onClick={() => void run("mod", async () => {
              await api(`/community-posts/${moderating!.post.id}/moderate`, { method: "POST", body: { action: moderating!.action, reason: modReason } });
              setModerating(null); await refresh();
            }, "Done")}>Confirm</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!members} onClose={() => setMembers(null)} title="Members">
        <ul className="max-h-[60vh] divide-y divide-white/10 overflow-y-auto p-5">
          {members?.data.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="flex-1"><span className="font-semibold">{m.displayName}</span> <span className="text-ink-400">@{m.handle}</span>{m.role === "moderator" && <Badge tone="success" className="ms-2">Moderator</Badge>}{m.banned && <Badge tone="danger" className="ms-2">Banned</Badge>}{m.mutedUntil && new Date(m.mutedUntil) > new Date() && <Badge tone="warning" className="ms-2">Muted</Badge>}</span>
              {!m.banned && <>
                {m.mutedUntil && new Date(m.mutedUntil) > new Date() ? <Button size="sm" variant="ghost" onClick={() => void memberAction(m, "unmute")}>Unmute</Button> : <Button size="sm" variant="ghost" onClick={() => void memberAction(m, "mute", 24)}>Mute 24h</Button>}
                {members.canManageRoles && (m.role === "moderator" ? <Button size="sm" variant="ghost" onClick={() => void memberAction(m, "make_member")}>Remove moderator</Button> : <Button size="sm" variant="ghost" onClick={() => void memberAction(m, "make_moderator")}>Make moderator</Button>)}
                {members.canManageRoles && <Button size="sm" variant="ghost" className="text-danger-500" onClick={() => { if (confirm(`Ban ${m.displayName}? They can't rejoin.`)) void memberAction(m, "ban"); }}>Ban</Button>}
              </>}
            </li>
          ))}
          {members?.data.length === 0 && <p className="text-sm text-ink-400">No members yet.</p>}
        </ul>
      </Dialog>

      {reporting && <ReportDialog open onClose={() => setReporting(null)} targetType="community_post" targetId={reporting} />}
    </div>
  );
}

function PostView({ p, v, small, onReport, onModerate, onDelete }: {
  p: CommunityPost; v: CommunityDetail["viewer"]; small?: boolean; onReport: () => void; onModerate: (a: "hide" | "remove" | "restore") => void; onDelete: () => void;
}) {
  const name = p.author?.displayName ?? "Member";
  return (
    <div className={clsx(p.status !== "visible" && "opacity-70")}>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Avatar name={name} src={p.author?.avatarUrl ?? null} size={small ? 22 : 28} square={p.asBusiness} />
        <span className="font-semibold">{name}</span>
        {p.asBusiness && <Badge tone="info">Business</Badge>}
        <span className="text-ink-400"><LocalTime iso={p.createdAt} style="relative" /></span>
        {p.status !== "visible" && <Badge tone="warning">{p.status === "hidden" ? "Hidden" : "Removed"}</Badge>}
      </p>
      {p.body !== null ? <p className="mt-2 whitespace-pre-line text-ink-100">{p.body}</p> : <p className="mt-2 text-sm text-ink-400">This post isn&apos;t available.</p>}
      {p.moderationReason && <p className="mt-1 text-xs text-ink-400">Reason: {p.moderationReason}</p>}
      {v && (
        <div className="mt-2 flex flex-wrap gap-1">
          {!p.isMine && p.status === "visible" && <Button size="sm" variant="ghost" className="text-ink-400" icon={<Flag className="size-3.5" aria-hidden />} onClick={onReport}>Report</Button>}
          {p.isMine && p.status === "visible" && <Button size="sm" variant="ghost" className="text-ink-400" icon={<Trash2 className="size-3.5" aria-hidden />} onClick={onDelete}>Delete</Button>}
          {v.canModerate && p.status === "visible" && <>
            <Button size="sm" variant="ghost" className="text-ink-400" icon={<EyeOff className="size-3.5" aria-hidden />} onClick={() => onModerate("hide")}>Hide</Button>
            <Button size="sm" variant="ghost" className="text-ink-400" icon={<Shield className="size-3.5" aria-hidden />} onClick={() => onModerate("remove")}>Remove</Button>
          </>}
          {v.canModerate && p.status !== "visible" && p.moderationReason !== "Deleted by the author" && <Button size="sm" variant="ghost" className="text-ink-400" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={() => onModerate("restore")}>Restore</Button>}
        </div>
      )}
    </div>
  );
}

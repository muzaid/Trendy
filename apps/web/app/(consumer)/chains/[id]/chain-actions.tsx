"use client";

import { Reply, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useAuthGate } from "@/components/video/auth-gate";
import { api, ApiError } from "@/lib/api";
import type { VideoDto } from "@/lib/types";
import type { ChainDetail } from "@/lib/x4-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function ChainActions({ detail, myVideos, signedIn }: { detail: ChainDetail; myVideos: VideoDto[]; signedIn: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const gate = useAuthGate();
  const v = detail.viewer;
  const [videoId, setVideoId] = useState(myVideos[0]?.id ?? "");
  const [parent, setParent] = useState(detail.root.id);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const open = detail.chain.status === "active";

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try { await fn(); toast("success", ok); router.refresh(); return true; } catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); return false; } finally { setBusy(null); }
  }
  const parents = [{ id: detail.root.id, label: `The first video (${detail.chain.creator?.displayName ?? "starter"})` }, ...detail.responses.filter((r) => r.depth < detail.limits.maxDepth).map((r) => ({ id: r.videoId, label: `${r.author.displayName}'s answer (level ${r.depth})` }))];

  if (!open) return <p className="mt-6 text-sm text-ink-400"><Tr>{"This chain is closed to new answers."}</Tr></p>;
  if (!signedIn) return <Button className="mt-6" icon={<Reply className="size-4" aria-hidden />} onClick={() => gate.require(tr("Log in to answer this challenge"))}><Tr>{"Answer the challenge"}</Tr></Button>;

  return (
    <div className="mt-6 space-y-5">
      {v?.canRespond ? (
        myVideos.length === 0 ? (
          <p className="text-sm text-ink-300"><Tr>{"Post a public video to answer."}</Tr>{" "}<Link href="/create" className="font-semibold underline"><Tr>{"Create one"}</Tr></Link></p>
        ) : (
          <form className="grid grid-cols-1 gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); await run("respond", () => api(`/chains/${detail.chain.id}/respond`, { method: "POST", body: { videoId, parentVideoId: parent } }), "Your answer is in the chain"); }}>
            <Field label={tr("Your video")}>{(p) => <Select {...p} value={videoId} onChange={(e) => setVideoId(e.target.value)}>{myVideos.map((x) => <option key={x.id} value={x.id}>{(x.caption || "Untitled video").slice(0, 60)}</option>)}</Select>}</Field>
            <Field label={tr("Answering")}>{(p) => <Select {...p} value={parent} onChange={(e) => setParent(e.target.value)}>{parents.map((x) => <option key={x.id} value={x.id}><Tr>{String(x.label ?? "")}</Tr></option>)}</Select>}</Field>
            <div className="sm:col-span-2"><Button type="submit" loading={busy === "respond"} disabled={!videoId} icon={<Reply className="size-4" aria-hidden />}><Tr>{"Add my answer"}</Tr></Button>
              <span className="ms-3 text-xs text-ink-400"><Tr>{"Up to"}</Tr>{" "}{detail.limits.responsesPerUserPerChain}{" "}<Tr>{"answers per person ("}</Tr>{v.myResponses}{" "}<Tr>{"used)."}</Tr></span></div>
          </form>
        )
      ) : <p className="text-sm text-ink-400"><Tr>{"You've added the maximum of"}</Tr>{" "}{detail.limits.responsesPerUserPerChain}{" "}<Tr>{"answers to this chain."}</Tr></p>}

      <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run("invite", () => api(`/chains/${detail.chain.id}/invite`, { method: "POST", body: { handle } }), "Invitation sent")) setHandle(""); }}>
        <div className="min-w-48 flex-1"><Field label={tr("Invite someone")} hint={`They choose whether to join. ${detail.limits.invitesPerDay} invitations a day.`}>{(p) => <Input {...p} value={handle} placeholder="@handle" onChange={(e) => setHandle(e.target.value)} />}</Field></div>
        <Button type="submit" variant="secondary" loading={busy === "invite"} disabled={handle.trim().length < 2} icon={<Send className="size-4" aria-hidden />}><Tr>{"Invite"}</Tr></Button>
      </form>

      {v?.isCreator && <Button size="sm" variant="ghost" className="text-ink-300" loading={busy === "close"} onClick={() => { if (confirm("Close this chain? No one will be able to add answers.")) void run("close", () => api(`/chains/${detail.chain.id}/close`, { method: "POST" }), "Chain closed"); }}><Tr>{"Close chain"}</Tr></Button>}
    </div>
  );
}

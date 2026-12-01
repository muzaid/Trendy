"use client";

import { CHAIN_INVITE_LABELS, CHAIN_INVITE_SETTINGS, type ChainInviteSetting } from "@vybe/domain";
import { Link2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { VideoDto } from "@/lib/types";
import type { ChainInvitation } from "@/lib/x4-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const label = (v: VideoDto) => (v.caption || "Untitled video").slice(0, 60);

export function StartChain({ videos }: { videos: VideoDto[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [videoId, setVideoId] = useState(videos[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/chains", { method: "POST", body: { videoId, title, description } });
      router.push(`/chains/${r.id}`);
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't start the chain"); } finally { setBusy(false); }
  }
  return (
    <details className="mt-6 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-display text-lg font-semibold"><Link2 className="size-5 text-volt-400" aria-hidden /><Tr>{"Start a chain"}</Tr></summary>
      {videos.length === 0 ? <p className="mt-3 text-sm text-ink-300"><Tr>{"Post a public video first."}</Tr>{" "}<Link href="/create" className="font-semibold underline"><Tr>{"Create one"}</Tr></Link></p> : (
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Field label={tr("Your video")}>{(p) => <Select {...p} value={videoId} onChange={(e) => setVideoId(e.target.value)}>{videos.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}</Select>}</Field>
          <Field label={tr("Challenge title")}>{(p) => <Input {...p} value={title} maxLength={80} placeholder={tr("One-minute plate-up")} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <div className="sm:col-span-2"><Field label={tr("What should people do?")} optional>{(p) => <Textarea {...p} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />}</Field></div>
          <div><Button type="submit" loading={busy} disabled={!videoId || title.trim().length < 4}><Tr>{"Start chain"}</Tr></Button></div>
        </form>
      )}
    </details>
  );
}

export function ChainInvites({ invites, setting }: { invites: ChainInvitation[]; setting: ChainInviteSetting }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(setting);
  async function save(v: ChainInviteSetting) {
    setValue(v);
    try { await api("/me/chain-settings", { method: "PUT", body: { invites: v } }); toast("success", tr("Saved")); } catch { toast("error", tr("Couldn't save")); }
  }
  async function decline(id: string) {
    try { await api(`/chain-invitations/${id}/decline`, { method: "POST" }); router.refresh(); } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't decline"); }
  }
  return (
    <section aria-labelledby="inv" className="mt-6 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="inv" className="flex items-center gap-2 font-display text-lg font-semibold"><Mail className="size-5 text-volt-400" aria-hidden /><Tr>{"Invitations"}</Tr>{invites.length ? ` (${invites.length})` : ""}</h2>
        <label className="flex items-center gap-2 text-sm text-ink-300"><Tr>{"Who can invite me"}</Tr><select className="h-9 rounded-full bg-white/5 px-3 text-ink-100 ring-1 ring-white/15" value={value} onChange={(e) => void save(e.target.value as ChainInviteSetting)}>
            {CHAIN_INVITE_SETTINGS.map((s) => <option key={s} value={s} className="text-ink-950"><Tr>{String(CHAIN_INVITE_LABELS[s] ?? "")}</Tr></option>)}
          </select>
        </label>
      </div>
      {invites.length === 0 ? <p className="mt-2 text-sm text-ink-400"><Tr>{"No pending invitations. People can send up to 5 a day, and only once per chain."}</Tr></p> : (
        <ul className="mt-3 space-y-2">
          {invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3 text-sm">
              <span className="flex-1"><bdi>{i.from.displayName}</bdi>{" "}<Tr>{"invited you to"}</Tr>{" "}<Link href={`/chains/${i.chain.id}`} className="font-semibold underline"><bdi>{i.chain.title}</bdi></Link></span>
              <Button size="sm" variant="ghost" onClick={() => void decline(i.id)}><Tr>{"Decline"}</Tr></Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

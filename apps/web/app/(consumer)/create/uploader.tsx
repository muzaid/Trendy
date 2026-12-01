"use client";

import { extractHashtags, MEDIA_LIMITS } from "@vybe/domain";
import clsx from "clsx";
import { Camera, CheckCircle2, CloudUpload, Film, Music2, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { duration } from "@/lib/format";
import { ProductPicker } from "@/components/product/product-picker";
import { ClipEditor } from "./editor";
import { Recorder, type PickedSound } from "./recorder";

interface Identity { id: string | null; name: string; sub: string; logoUrl: string | null }
interface Asset { id: string; status: string; durationMs: number | null; width: number | null; height: number | null; posterUrl: string | null; failureReason: string | null }

type Phase = { kind: "idle" } | { kind: "uploading"; pct: number } | { kind: "processing" } | { kind: "ready"; asset: Asset } | { kind: "error"; message: string };

const ACCEPT = MEDIA_LIMITS.video.mimeTypes.join(",");

/** Read duration/dimensions in the browser for instant feedback (server re-validates with ffmpeg). */
function probeLocal(file: File): Promise<{ durationMs: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.onloadedmetadata = () => { resolve({ durationMs: el.duration * 1000, width: el.videoWidth, height: el.videoHeight }); URL.revokeObjectURL(el.src); };
    el.onerror = () => { reject(new Error("unreadable")); URL.revokeObjectURL(el.src); };
    el.src = URL.createObjectURL(file);
  });
}

function putWithProgress(url: string, file: File, onProgress: (pct: number) => void): Promise<{ asset: Asset }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("content-type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: { asset?: Asset; error?: { message: string } } | null = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && body?.asset) resolve({ asset: body.asset });
      else reject(new Error(body?.error?.message ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Network error — check your connection and retry."));
    xhr.send(file);
  });
}

export function Uploader({ identities, initialIdentity, competition = null, sound = null }: { identities: Identity[]; initialIdentity: string | null; competition?: { id: string; title: string; hashtag: string | null } | null; sound?: PickedSound | null }) {
  const router = useRouter();
  const toast = useToast();
  const [identity, setIdentity] = useState<string | null>(initialIdentity);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [caption, setCaption] = useState(competition?.hashtag ? ` #${competition.hashtag}` : "");
  const [altText, setAltText] = useState("");
  const [visibility, setVisibility] = useState<"public" | "followers" | "private">("public");
  const [sponsored, setSponsored] = useState(false);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [saving, setSaving] = useState<"publish" | "draft" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Record → edit → upload. "editing" holds the raw clip until the person taps Next in the editor.
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState<File | null>(null);
  const [coverAssetId, setCoverAssetId] = useState<string | null>(null);
  const [usedSound, setUsedSound] = useState(false);
  const isBusiness = identity !== null;
  const tags = extractHashtags(caption);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function choose(f: File) {
    const lim = MEDIA_LIMITS.video;
    if (!(lim.mimeTypes as readonly string[]).includes(f.type)) return setPhase({ kind: "error", message: "Please choose an MP4, WebM or MOV video." });
    if (f.size > lim.maxBytes) return setPhase({ kind: "error", message: "That file is larger than 100 MB." });
    try {
      const meta = await probeLocal(f);
      if (meta.durationMs > lim.maxDurationMs) return setPhase({ kind: "error", message: `That video is ${duration(meta.durationMs)} long — the limit is 3:00.` });
      if (meta.durationMs < lim.minDurationMs) return setPhase({ kind: "error", message: "Videos must be at least 1 second long." });
    } catch {
      // Some containers (e.g. HEVC .mov) can't be previewed in every browser; let the server decide.
    }
    setPhase({ kind: "idle" });
    setEditing(f);
  }

  /** The editor's result: upload the final video (and the picked cover, if any). */
  async function useEdited({ video, cover, usedSound: used }: { video: File; cover: Blob | null; usedSound: boolean }) {
    if (preview) URL.revokeObjectURL(preview);
    setEditing(null);
    setFile(video);
    setPreview(URL.createObjectURL(video));
    setUsedSound(used);
    setCoverAssetId(null);
    if (cover) void uploadCover(cover);
    await upload(video, null);
  }

  async function uploadCover(cover: Blob) {
    try {
      const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", {
        method: "POST", body: { kind: "image", mimeType: "image/jpeg", byteSize: cover.size, businessId: identity ?? undefined },
      });
      const res = await fetch(s.upload.url, { method: "PUT", credentials: "same-origin", headers: { "content-type": "image/jpeg" }, body: cover });
      if (res.ok) setCoverAssetId(s.asset.id);
    } catch {
      /* the automatic cover is used instead */
    }
  }

  async function upload(f: File, existingSession: string | null) {
    setPhase({ kind: "uploading", pct: 0 });
    try {
      let id = existingSession;
      let url = id ? `/api/v1/media/uploads/${id}` : "";
      if (!id) {
        const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", {
          method: "POST", body: { kind: "video", mimeType: f.type, byteSize: f.size, businessId: identity ?? undefined },
        });
        id = s.asset.id;
        url = s.upload.url;
        setSessionId(id);
      }
      const res = await putWithProgress(url, f, (pct) => setPhase(pct >= 100 ? { kind: "processing" } : { kind: "uploading", pct }));
      setPhase({ kind: "ready", asset: res.asset });
    } catch (e) {
      setPhase({ kind: "error", message: e instanceof Error ? e.message : "Upload failed" });
    }
  }

  function reset() {
    if (preview) URL.revokeObjectURL(preview);
    if (sessionId && phase.kind === "ready") void api(`/media/${sessionId}`, { method: "DELETE" }).catch(() => {});
    setFile(null); setPreview(null); setSessionId(null); setPhase({ kind: "idle" }); setCoverAssetId(null); setUsedSound(false); setEditing(null);
  }

  async function submit(publish: boolean) {
    if (phase.kind !== "ready") return;
    setSaving(publish ? "publish" : "draft");
    try {
      const res = await api<{ video: { id: string; status: string; moderationStatus: string; moderationReason: string | null } }>("/videos", {
        method: "POST",
        body: {
          mediaAssetId: phase.asset.id, businessId: identity ?? undefined, caption, altText: altText.trim() || undefined,
          visibility, isSponsored: sponsored, publish, productIds: identity ? productIds : undefined,
          coverAssetId: coverAssetId ?? undefined, soundVideoId: usedSound && sound ? sound.videoId : undefined,
        },
      });
      const v = res.video;
      if (!publish) {
        toast("success", "Draft saved");
        router.push(identity ? `/studio/${identity}/content` : "/me");
      } else if (v.moderationStatus === "flagged") {
        toast("success", "Posted — it will appear publicly after a quick review.");
        router.push(competition ? `/c/${competition.id}/enter?video=${v.id}` : `/v/${v.id}`);
      } else {
        toast("success", "Your video is live");
        router.push(competition ? `/c/${competition.id}/enter?video=${v.id}` : `/v/${v.id}`);
      }
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't post the video");
      setSaving(null);
    }
  }

  const locked = phase.kind !== "idle" && phase.kind !== "error";

  return (
    <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
      {competition && (
        <div className="rounded-2xl bg-gold-400/10 p-4 text-sm text-ink-100 ring-1 ring-gold-500/30 lg:col-span-2">
          Posting an entry for <strong>{competition.title}</strong>. After it&apos;s posted you&apos;ll confirm your entry.
          {competition.hashtag ? ` Keep #${competition.hashtag} in your caption.` : ""}
        </div>
      )}
      <div className="space-y-6">
        {/* identity */}
        <fieldset disabled={locked}>
          <legend className="mb-3 text-sm font-medium text-ink-100">Post as</legend>
          <div className="flex flex-wrap gap-2">
            {identities.map((i) => (
              <button
                key={i.id ?? "me"} type="button" onClick={() => { setIdentity(i.id); setProductIds([]); if (i.id === null && visibility === "followers") setVisibility("public"); }}
                aria-pressed={identity === i.id}
                className={clsx("flex items-center gap-3 rounded-2xl py-2 pe-4 ps-2 text-start ring-1 transition disabled:opacity-60", identity === i.id ? "bg-volt-400/10 ring-volt-400" : "ring-white/10 hover:ring-white/25")}
              >
                <Avatar name={i.name} src={i.logoUrl} size={36} square={i.id !== null} />
                <span><span className="block text-sm font-semibold">{i.name}</span><span className="block text-xs text-ink-400">{i.sub}</span></span>
              </button>
            ))}
          </div>
          {locked && <p className="mt-2 text-xs text-ink-400">To post as someone else, remove the current video first.</p>}
        </fieldset>

        {sound && !file && (
          <p className="flex items-center gap-2 rounded-2xl bg-volt-400/10 p-3 text-sm ring-1 ring-volt-400/30"><Music2 className="size-4 shrink-0 text-volt-400" aria-hidden /><span>Using <strong>Original sound · {sound.by}</strong>. Record with it, or add it to a video you upload.</span></p>
        )}
        {/* file */}
        {recording ? (
          <Recorder sound={sound} onCancel={() => setRecording(false)} onDone={(f) => { setRecording(false); setEditing(f); }} />
        ) : editing ? (
          <ClipEditor file={editing} sound={sound} onBack={() => setEditing(null)} onDone={(out) => void useEdited(out)} />
        ) : !file ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void choose(f); }}
            className={clsx("flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-16 text-center transition", drag ? "border-volt-400 bg-volt-400/5" : "border-white/15 bg-white/[0.02]")}
          >
            <span className="grid size-16 place-items-center rounded-2xl bg-volt-400/10 text-volt-400"><CloudUpload className="size-8" aria-hidden /></span>
            <p className="mt-5 font-display text-xl font-semibold">Record or upload a video</p>
            <p className="mt-1 text-sm text-ink-400">Trim it, add text and pick a cover before posting.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Button icon={<Camera className="size-4" aria-hidden />} onClick={() => setRecording(true)}>Record</Button>
              <Button variant="secondary" icon={<CloudUpload className="size-4" aria-hidden />} onClick={() => inputRef.current?.click()}>Upload a file</Button>
            </div>
            <p className="mt-3 hidden text-xs text-ink-500 md:block">You can also drag a video here.</p>
            <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void choose(f); e.target.value = ""; }} aria-label="Choose a video file" />
            {phase.kind === "error" && <Alert kind="danger" className="mt-6 text-start">{phase.message}</Alert>}
          </div>
        ) : (
          <div className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
            <div className="flex items-center gap-3">
              <Film className="size-5 shrink-0 text-ink-300" aria-hidden />
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{file.name} <span className="text-ink-400">· {(file.size / 1024 / 1024).toFixed(1)} MB</span></p>
              <button onClick={reset} disabled={phase.kind === "uploading" || phase.kind === "processing" || !!saving} className="rounded-full p-1.5 text-ink-300 hover:bg-white/10 hover:text-white disabled:opacity-40" aria-label="Remove video"><X className="size-4" /></button>
            </div>
            <div className="mt-4" aria-live="polite">
              {phase.kind === "uploading" && (
                <>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={phase.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                    <div className="h-full rounded-full bg-volt-400 transition-[width]" style={{ width: `${phase.pct}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-ink-300">Uploading… {phase.pct}%</p>
                </>
              )}
              {phase.kind === "processing" && <p className="text-sm text-ink-300">Processing — checking the file and generating a cover…</p>}
              {phase.kind === "ready" && (
                <p className="flex items-center gap-2 text-sm text-success-500"><CheckCircle2 className="size-4" aria-hidden />Ready{phase.asset.durationMs ? ` · ${duration(phase.asset.durationMs)}` : ""}{phase.asset.width ? ` · ${phase.asset.width}×${phase.asset.height}` : ""}</p>
              )}
              {phase.kind === "error" && (
                <div className="space-y-3">
                  <Alert kind="danger">{phase.message}</Alert>
                  <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => file && upload(file, sessionId)}>Retry upload</Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* details */}
        <div className="space-y-5">
          <Field label="Caption" hint={`${caption.length}/2200${tags.length ? ` · ${tags.map((t) => `#${t}`).join(" ")}` : " · add #hashtags to help people find it"}`}>
            {(p) => <Textarea {...p} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Tell people what they're watching… #hashtags" />}
          </Field>
          <Field label="Accessibility description" optional hint="Describes the video for people using screen readers.">
            {(p) => <Input {...p} maxLength={500} value={altText} onChange={(e) => setAltText(e.target.value)} placeholder="e.g. Chef pulls a flatbread from a wood oven" />}
          </Field>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Who can watch">
              {(p) => (
                <Select {...p} value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)}>
                  <option value="public">Everyone</option>
                  {isBusiness && <option value="followers">Followers only</option>}
                  <option value="private">Only me{isBusiness ? " & my team" : ""}</option>
                </Select>
              )}
            </Field>
          </div>
          <Checkbox checked={sponsored} onChange={(e) => setSponsored(e.target.checked)} label="Paid partnership — this video promotes a brand in exchange for payment or gifts. A “Paid partnership” label will be shown." />
          {identity && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-ink-100">Tag products</legend>
              <p className="mb-3 text-[13px] text-ink-400">Viewers can tap a tagged product to see details and buy. Up to 5.</p>
              <ProductPicker businessId={identity} value={productIds} onChange={setProductIds} />
            </fieldset>
          )}
          <p className="text-xs text-ink-500">Captions are checked by an automated moderation stand-in (development mock). Scheduled publishing arrives in a later milestone.</p>
        </div>
      </div>

      {/* preview + actions */}
      <aside className={clsx("space-y-4 lg:sticky lg:top-24 lg:self-start", (recording || editing) && "hidden lg:block")}>
        <div className="relative mx-auto aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-3xl bg-ink-900 ring-1 ring-white/10">
          {preview ? (
            <video src={preview} className="size-full object-cover" muted loop playsInline autoPlay controls={false} aria-label="Preview of your video" />
          ) : (
            <div className="grid size-full place-items-center text-sm text-ink-500">Preview</div>
          )}
          {caption && preview && (
            <p className="absolute inset-x-0 bottom-0 line-clamp-3 bg-gradient-to-t from-black/80 to-transparent p-4 pt-10 text-[13px] text-white">{caption}</p>
          )}
        </div>
        <Button className="w-full" size="lg" disabled={phase.kind !== "ready"} loading={saving === "publish"} onClick={() => submit(true)}>Post video</Button>
        <Button className="w-full" variant="secondary" disabled={phase.kind !== "ready" || !!saving} loading={saving === "draft"} onClick={() => submit(false)}>Save as draft</Button>
      </aside>
    </div>
  );
}

"use client";

import clsx from "clsx";
import { ImageIcon, Music2, Scissors, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { captureFrame, composeVideo, drawOverlay, needsCompose, type Overlay, type SoundChoice } from "@/lib/compose-video";
import { duration as fmt } from "@/lib/format";
import type { PickedSound } from "./recorder";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

type Tab = "trim" | "text" | "cover" | "sound";

/** Edit a clip before posting: trim, text on screen, cover frame, and (when picked) the reused sound. */
export function ClipEditor({ file, sound, onDone, onBack }: {
  file: File; sound: PickedSound | null;
  onDone: (out: { video: File; cover: Blob | null; usedSound: boolean }) => void; onBack: () => void;
}) {
  const tr = useTr();
  const toast = useToast();
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const video = useRef<HTMLVideoElement>(null);
  const overlayCanvas = useRef<HTMLCanvasElement>(null);
  const [dur, setDur] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [tab, setTab] = useState<Tab>("trim");
  const [overlay, setOverlay] = useState<Overlay>({ text: "", position: "bottom", color: "white" });
  const [coverAt, setCoverAt] = useState<number | null>(null);
  // A sound picked with "Use this sound": by default it replaces the clip's audio (a recording already contains it).
  const [soundMode, setSoundMode] = useState<"keep" | SoundChoice["mode"]>(sound && file.name.startsWith("vybe-recording") ? "keep" : sound ? "replace" : "keep");
  const [progress, setProgress] = useState<number | null>(null);

  // Recordings from some browsers report Infinity until seeked to the end; resolve the real duration.
  function onMeta() {
    const v = video.current!;
    const set = (d: number) => { setDur(d); setStart(0); setEnd(d); };
    if (Number.isFinite(v.duration) && v.duration > 0) { set(v.duration); return; }
    const fix = () => { v.removeEventListener("durationchange", fix); if (Number.isFinite(v.duration)) { set(v.duration); v.currentTime = 0; } };
    v.addEventListener("durationchange", fix);
    v.currentTime = 1e7;
  }

  // Loop the preview inside the trimmed range.
  function onTime() {
    const v = video.current!;
    if (dur && (v.currentTime < start - 0.05 || v.currentTime >= end)) v.currentTime = start;
  }

  // Live preview of the text overlay, drawn the same way as the final video.
  useEffect(() => {
    const c = overlayCanvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawOverlay(ctx, c.width, c.height, overlay);
  }, [overlay]);

  const opts = { start, end, overlay: overlay.text.trim() ? overlay : null, sound: sound && soundMode !== "keep" ? { url: sound.url, mode: soundMode } : null };
  const length = Math.max(0, end - start);

  async function next() {
    if (length < 1) { toast("error", tr("Keep at least 1 second.")); return; }
    try {
      let out: File = file;
      if (dur && needsCompose(opts, dur)) {
        setProgress(0);
        out = await composeVideo(file, opts, setProgress);
      }
      const cover = coverAt !== null ? await captureFrame(file, coverAt, opts.overlay) : null;
      onDone({ video: out, cover, usedSound: !!sound && (soundMode !== "keep" || file.name.startsWith("vybe-recording")) });
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Couldn't prepare the video");
      setProgress(null);
    }
  }

  const tabs: { key: Tab; label: string; icon: typeof Scissors }[] = [
    { key: "trim", label: "Trim", icon: Scissors },
    { key: "text", label: "Text", icon: Type },
    { key: "cover", label: "Cover", icon: ImageIcon },
    ...(sound ? [{ key: "sound" as Tab, label: "Sound", icon: Music2 }] : []),
  ];

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
      <div className="relative mx-auto aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-3xl bg-black ring-1 ring-white/10">
        <video ref={video} src={url} className="size-full object-cover" autoPlay loop muted={soundMode === "replace"} playsInline controls={false}
          onLoadedMetadata={onMeta} onTimeUpdate={onTime} aria-label={tr("Preview of your clip")} />
        <canvas ref={overlayCanvas} width={360} height={640} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
        {progress !== null && (
          <div className="absolute inset-0 grid place-items-center bg-ink-950/80 p-6 text-center" aria-live="polite">
            <div className="w-full">
              <p className="font-semibold"><Tr>{"Putting your video together…"}</Tr>{" "}{Math.round(progress * 100)}%</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-volt-400" style={{ width: `${progress * 100}%` }} /></div>
              <p className="mt-2 text-xs text-ink-400"><Tr>{"Keep this screen open."}</Tr></p>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-5">
        <div className="flex gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-white/10" role="tablist" aria-label={tr("Edit")}>
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={clsx("flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold", tab === t.key ? "bg-white text-ink-950" : "text-ink-200 hover:text-white")}>
              <t.icon className="size-4" aria-hidden /><Tr>{String(t.label ?? "")}</Tr>
            </button>
          ))}
        </div>

        {tab === "trim" && (
          <div className="space-y-4" role="tabpanel">
            <p className="text-sm text-ink-300"><Tr>{"Keep"}</Tr>{" "}{fmt(length * 1000)}{" "}<Tr>{"of"}</Tr>{" "}{fmt(dur * 1000)}.</p>
            <label className="block text-sm"><Tr>{"Start"}</Tr>{" "}<span className="text-ink-400">{start.toFixed(1)}s</span>
              <input type="range" min={0} max={dur} step={0.1} value={start} onChange={(e) => { const v = Math.min(Number(e.target.value), end - 1); setStart(Math.max(0, v)); if (video.current) video.current.currentTime = Math.max(0, v); }} className="mt-2 w-full accent-volt-400" />
            </label>
            <label className="block text-sm"><Tr>{"End"}</Tr>{" "}<span className="text-ink-400">{end.toFixed(1)}s</span>
              <input type="range" min={0} max={dur} step={0.1} value={end} onChange={(e) => setEnd(Math.max(Number(e.target.value), start + 1))} className="mt-2 w-full accent-volt-400" />
            </label>
          </div>
        )}

        {tab === "text" && (
          <div className="space-y-4" role="tabpanel">
            <Field label={tr("Text on screen")} optional hint={tr("Shown for the whole video.")}>{(p) => <Input {...p} maxLength={120} value={overlay.text} onChange={(e) => setOverlay({ ...overlay, text: e.target.value })} placeholder={tr("e.g. 60-second za'atar flatbread")} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={tr("Position")}>{(p) => <Select {...p} value={overlay.position} onChange={(e) => setOverlay({ ...overlay, position: e.target.value as Overlay["position"] })}><option value="top">{tr("Top")}</option><option value="middle">{tr("Middle")}</option><option value="bottom">{tr("Bottom")}</option></Select>}</Field>
              <Field label={tr("Style")}>{(p) => <Select {...p} value={overlay.color} onChange={(e) => setOverlay({ ...overlay, color: e.target.value as Overlay["color"] })}><option value="white">{tr("White on dark")}</option><option value="volt">{tr("Dark on lime")}</option><option value="black">{tr("Dark on white")}</option></Select>}</Field>
            </div>
          </div>
        )}

        {tab === "cover" && (
          <div className="space-y-3" role="tabpanel">
            <p className="text-sm text-ink-300"><Tr>{"Pick the frame people see before they tap play."}</Tr></p>
            <input type="range" min={start} max={Math.max(start, end - 0.1)} step={0.1} value={coverAt ?? start} aria-label={tr("Cover frame")}
              onChange={(e) => { const t = Number(e.target.value); setCoverAt(t); if (video.current) { video.current.pause(); video.current.currentTime = t; } }} className="w-full accent-volt-400" />
            <p className="text-xs text-ink-400"><Tr>{coverAt === null ? "Automatic cover" : `Cover at ${coverAt.toFixed(1)}s`}</Tr>{coverAt !== null && <> · <button type="button" className="underline" onClick={() => { setCoverAt(null); void video.current?.play(); }}><Tr>{"Use automatic"}</Tr></button></>}</p>
          </div>
        )}

        {tab === "sound" && sound && (
          <div className="space-y-3" role="tabpanel">
            <p className="flex items-center gap-2 text-sm"><Music2 className="size-4 text-volt-400" aria-hidden /><Tr>{"Original sound ·"}</Tr>{" "}{sound.by}</p>
            <Field label={tr("How to use it")}>{(p) => (
              <Select {...p} value={soundMode} onChange={(e) => setSoundMode(e.target.value as typeof soundMode)}>
                {file.name.startsWith("vybe-recording") && <option value="keep">{tr("Already in my recording")}</option>}
                <option value="replace">{tr("Replace my clip's audio")}</option>
                <option value="mix">{tr("Mix with my clip's audio")}</option>
                {!file.name.startsWith("vybe-recording") && <option value="keep">{tr("Don't use it")}</option>}
              </Select>
            )}</Field>
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-2">
          <Button onClick={() => void next()} loading={progress !== null} disabled={!dur}><Tr>{"Next"}</Tr></Button>
          <Button variant="secondary" onClick={onBack} disabled={progress !== null}><Tr>{"Start over"}</Tr></Button>
        </div>
        <p className="text-xs text-ink-500"><Tr>{"Edits are made on your device. Long videos take as long as they play."}</Tr></p>
      </div>
    </div>
  );
}

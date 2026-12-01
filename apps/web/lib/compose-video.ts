/**
 * In-browser video editing for Create: trim, a text overlay, and a reused sound (replace or mix), re-encoded with
 * the browser's own MediaRecorder. Runs in real time on the device; nothing leaves it until the person posts.
 */
import { recordingType } from "./branded-video";

export type TextPosition = "top" | "middle" | "bottom";
export interface Overlay { text: string; position: TextPosition; color: "white" | "volt" | "black" }
export interface SoundChoice { url: string; mode: "replace" | "mix" }
export interface ComposeOptions { start: number; end: number; overlay: Overlay | null; sound: SoundChoice | null }

const COLORS = { white: { fg: "#ffffff", bg: "rgba(0,0,0,0.55)" }, volt: { fg: "#080915", bg: "#C8FF3C" }, black: { fg: "#080915", bg: "rgba(255,255,255,0.92)" } } as const;

/** Wrap text to the given width; returns lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > max && line) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines.slice(0, 6);
}

/** Draw the overlay as rounded caption boxes, the same way the live preview shows it. */
export function drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, o: Overlay) {
  if (!o.text.trim()) return;
  const size = Math.round(w / 15);
  ctx.save();
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrap(ctx, o.text.trim(), w * 0.8);
  const lh = size * 1.35;
  const total = lines.length * lh;
  const top = o.position === "top" ? h * 0.14 : o.position === "middle" ? h / 2 - total / 2 : h * 0.72 - total;
  const c = COLORS[o.color];
  lines.forEach((l, i) => {
    const y = top + i * lh + lh / 2;
    const tw = ctx.measureText(l).width;
    ctx.fillStyle = c.bg;
    ctx.beginPath();
    ctx.roundRect(w / 2 - tw / 2 - size * 0.45, y - lh / 2 + 2, tw + size * 0.9, lh - 4, size * 0.3);
    ctx.fill();
    ctx.fillStyle = c.fg;
    ctx.fillText(l, w / 2, y + 1);
  });
  ctx.restore();
}

function once(el: HTMLMediaElement, ev: string) {
  return new Promise<void>((res, rej) => {
    const ok = () => { cleanup(); res(); };
    const bad = () => { cleanup(); rej(new Error("Couldn't read the media")); };
    const cleanup = () => { el.removeEventListener(ev, ok); el.removeEventListener("error", bad); };
    el.addEventListener(ev, ok);
    el.addEventListener("error", bad);
  });
}

/** True when the clip needs re-encoding (anything other than posting the file as it is). */
export function needsCompose(o: ComposeOptions, duration: number) {
  return o.start > 0.05 || o.end < duration - 0.05 || !!o.overlay?.text.trim() || !!o.sound;
}

export async function composeVideo(source: Blob, o: ComposeOptions, onProgress: (p: number) => void, signal?: AbortSignal): Promise<File> {
  const type = recordingType();
  if (!type) throw new Error("This browser can't edit videos. Post it without edits, or try Chrome or Safari.");
  const srcUrl = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = srcUrl;
  video.playsInline = true;
  video.preload = "auto";
  await once(video, "loadedmetadata");
  const scale = Math.min(1, 720 / (video.videoWidth || 720));
  const w = Math.round(((video.videoWidth || 720) * scale) / 2) * 2;
  const h = Math.round(((video.videoHeight || 1280) * scale) / 2) * 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const audio = new AudioContext();
  const dest = audio.createMediaStreamDestination();
  const original = audio.createGain();
  original.gain.value = o.sound?.mode === "replace" ? 0 : 1;
  audio.createMediaElementSource(video).connect(original).connect(dest);
  let soundEl: HTMLAudioElement | null = null;
  if (o.sound) {
    soundEl = new Audio();
    soundEl.src = o.sound.url;
    soundEl.preload = "auto";
    await once(soundEl, "canplay");
    const g = audio.createGain();
    g.gain.value = o.sound.mode === "mix" ? 0.7 : 1;
    audio.createMediaElementSource(soundEl).connect(g).connect(dest);
  }

  const stream = canvas.captureStream(30);
  for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);
  const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 5_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });

  video.currentTime = o.start;
  await once(video, "seeked");
  ctx.drawImage(video, 0, 0, w, h);
  if (o.overlay) drawOverlay(ctx, w, h, o.overlay);

  let raf = 0;
  const finish = () => { cancelAnimationFrame(raf); video.pause(); soundEl?.pause(); if (rec.state !== "inactive") rec.stop(); };
  const frame = () => {
    if (video.currentTime >= o.end || video.ended) { finish(); return; }
    ctx.drawImage(video, 0, 0, w, h);
    if (o.overlay) drawOverlay(ctx, w, h, o.overlay);
    onProgress(Math.min(1, (video.currentTime - o.start) / Math.max(0.1, o.end - o.start)));
    raf = requestAnimationFrame(frame);
  };
  signal?.addEventListener("abort", finish);
  video.onended = finish;

  await audio.resume();
  rec.start(500);
  await Promise.all([video.play(), soundEl?.play()]);
  raf = requestAnimationFrame(frame);
  await stopped;
  void audio.close();
  URL.revokeObjectURL(srcUrl);
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const base = type.mime.split(";")[0]!;
  return new File(chunks, `vybe-edit.${type.ext}`, { type: base });
}

/** A still frame at `time` as a JPEG (the cover picker). */
export async function captureFrame(source: Blob | string, time: number, overlay: Overlay | null = null): Promise<Blob> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  await once(video, "loadedmetadata");
  video.currentTime = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.05));
  await once(video, "seeked");
  const scale = Math.min(1, 1080 / (video.videoWidth || 1080));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((video.videoWidth || 720) * scale);
  canvas.height = Math.round((video.videoHeight || 1280) * scale);
  const cctx = canvas.getContext("2d")!;
  cctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  if (overlay) drawOverlay(cctx, canvas.width, canvas.height, overlay);
  if (typeof source !== "string") URL.revokeObjectURL(url);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't capture the cover"))), "image/jpeg", 0.88));
}

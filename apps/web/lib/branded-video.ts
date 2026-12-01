/**
 * Makes a shareable copy of a video in the browser: the original frames and sound with a VYBE watermark
 * (logo, the creator's @handle) and a short end card, so posts on other apps lead people back here.
 * Re-encoding happens in real time (a 20-second video takes about 20 seconds); nothing is uploaded.
 */

export interface BrandInput {
  src: string;
  handle: string;
  /** End-card line, e.g. "Join The Spice Challenge on VYBE". */
  cta: string;
}

const END_CARD_MS = 1800;
const VOLT = "#C8FF3C";
const INK = "#080915";

/** The best container the browser can record: MP4 (plays everywhere, incl. Instagram/WhatsApp) or WebM. */
export function recordingType(): { mime: string; ext: "mp4" | "webm" } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const mime of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext: mime.startsWith("video/mp4") ? "mp4" : "webm" };
  }
  return null;
}

function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const k = s / 40;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.fillStyle = VOLT;
  ctx.beginPath();
  ctx.roundRect(0, 0, 40, 40, 11);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D("M10 12.5 17.6 28a1.6 1.6 0 0 0 2.9 0L22 25"));
  ctx.stroke(new Path2D("M24.5 19.5 30 11.5"));
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(30.5, 27.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, handle: string, t: number) {
  // Moves between two corners halfway through, like other apps' watermarks, so it can't simply be cropped off.
  const unit = Math.round(w / 22);
  const top = t < 0.5;
  const x = Math.round(w * 0.045);
  const y = top ? Math.round(h * 0.06) : Math.round(h * 0.8);
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = unit * 0.4;
  drawMark(ctx, x, y, unit * 1.6);
  ctx.fillStyle = "white";
  ctx.font = `800 ${Math.round(unit * 0.95)}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText("VYBE", x + unit * 2, y + unit * 0.55);
  ctx.font = `600 ${Math.round(unit * 0.72)}px system-ui, sans-serif`;
  ctx.fillText(`@${handle}`, x + unit * 2, y + unit * 1.35);
  ctx.restore();
}

function drawEndCard(ctx: CanvasRenderingContext2D, w: number, h: number, input: BrandInput) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, w, h);
  const unit = w / 12;
  drawMark(ctx, w / 2 - unit * 1.2, h * 0.32, unit * 2.4);
  ctx.textAlign = "center";
  ctx.fillStyle = "white";
  ctx.font = `800 ${Math.round(unit * 0.95)}px system-ui, sans-serif`;
  ctx.fillText("VYBE", w / 2, h * 0.32 + unit * 3.4);
  ctx.fillStyle = VOLT;
  ctx.font = `700 ${Math.round(unit * 0.5)}px system-ui, sans-serif`;
  ctx.fillText(`@${input.handle}`, w / 2, h * 0.32 + unit * 4.3);
  ctx.fillStyle = "#c9ccdf";
  ctx.font = `500 ${Math.round(unit * 0.42)}px system-ui, sans-serif`;
  const words = input.cta.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const wd of words) {
    if (ctx.measureText(`${line} ${wd}`).width > w * 0.8 && line) { lines.push(line); line = wd; } else line = line ? `${line} ${wd}` : wd;
  }
  lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, w / 2, h * 0.32 + unit * (5.3 + i * 0.6)));
  ctx.textAlign = "start";
}

export async function renderBrandedVideo(input: BrandInput, onProgress: (p: number) => void, signal?: AbortSignal): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  const type = recordingType();
  if (!type) throw new Error("This browser can't save videos. Try Chrome or Safari.");

  const video = document.createElement("video");
  video.src = input.src;
  video.playsInline = true;
  video.preload = "auto";
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error("Couldn't load the video"));
  });

  // Up to 720px wide keeps encoding real-time on phones.
  const scale = Math.min(1, 720 / (video.videoWidth || 720));
  const w = Math.round((video.videoWidth || 720) * scale / 2) * 2;
  const h = Math.round((video.videoHeight || 1280) * scale / 2) * 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const stream = canvas.captureStream(30);
  // Route the sound into the recording only (not the speakers).
  const audio = new AudioContext();
  const source = audio.createMediaElementSource(video);
  const dest = audio.createMediaStreamDestination();
  source.connect(dest);
  for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);

  const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });

  const duration = (video.duration || 1) * 1000;
  let raf = 0;
  let endStart = 0;
  const frame = () => {
    if (endStart) {
      drawEndCard(ctx, w, h, input);
      const p = (performance.now() - endStart) / END_CARD_MS;
      onProgress(Math.min(1, 0.95 + p * 0.05));
      if (p >= 1) { rec.stop(); return; }
    } else {
      ctx.drawImage(video, 0, 0, w, h);
      const t = video.currentTime * 1000 / duration;
      drawWatermark(ctx, w, h, input.handle, t);
      onProgress(Math.min(0.95, t * 0.95));
    }
    raf = requestAnimationFrame(frame);
  };
  video.onended = () => { endStart = performance.now(); };
  signal?.addEventListener("abort", () => { cancelAnimationFrame(raf); video.pause(); if (rec.state !== "inactive") rec.stop(); });

  await audio.resume();
  rec.start(500);
  await video.play();
  raf = requestAnimationFrame(frame);
  await stopped;
  cancelAnimationFrame(raf);
  video.pause();
  void audio.close();
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  return { blob: new Blob(chunks, { type: type.mime.split(";")[0] }), ext: type.ext };
}

/** Hand the file to the phone's share sheet (Save Video / Instagram / WhatsApp) or download it. */
export async function deliverFile(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "VYBE video" });
      return;
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

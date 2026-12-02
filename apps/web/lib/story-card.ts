import QRCode from "qrcode";
import { trackedUrl } from "./share-platforms";

/**
 * A 9:16 "story card" for an entry (Instagram / TikTok / WhatsApp Status): the entry's cover, the challenge, a call to
 * action and a QR code that opens the entry. Drawn in the browser; nothing is uploaded.
 */
export interface StoryCardInput {
  posterUrl: string | null;
  challenge: string;
  business: string;
  /** "Vote for me", "Watch my entry"… already in the interface language. */
  cta: string;
  scanLabel: string;
  url: string;
  rtl: boolean;
}

const W = 1080;
const H = 1920;
const VOLT = "#C8FF3C";
const INK = "#080915";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("image"));
    img.src = src;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines = 2) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) { out.push(line); line = word; } else line = next;
  }
  out.push(line);
  if (out.length > lines) { out.length = lines; out[lines - 1] = `${out[lines - 1]!.replace(/\s+\S*$/, "")}…`; }
  return out;
}

function mark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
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

export async function makeStoryCard(input: StoryCardInput): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.direction = input.rtl ? "rtl" : "ltr";
  const font = (weight: number, size: number) => `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;

  // Background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#161a36");
  bg.addColorStop(1, INK);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(200, 160, 0, 200, 160, 900);
  glow.addColorStop(0, "rgba(200,255,60,0.28)");
  glow.addColorStop(1, "rgba(200,255,60,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Brand
  mark(ctx, 90, 110, 84);
  ctx.fillStyle = "#ffffff";
  ctx.font = font(800, 54);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("VYBE", 196, 152);

  // Challenge
  ctx.textAlign = "center";
  ctx.fillStyle = VOLT;
  ctx.font = font(700, 40);
  ctx.fillText(input.business, W / 2, 300);
  ctx.fillStyle = "#ffffff";
  ctx.font = font(800, 76);
  wrap(ctx, input.challenge, W - 180).forEach((l, i) => ctx.fillText(l, W / 2, 390 + i * 90));

  // Cover (9:16 frame)
  const fw = 600;
  const fh = 900;
  const fx = (W - fw) / 2;
  const fy = 560;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(fx, fy, fw, fh, 48);
  ctx.clip();
  ctx.fillStyle = "#0e1020";
  ctx.fillRect(fx, fy, fw, fh);
  if (input.posterUrl) {
    try {
      const img = await loadImage(input.posterUrl);
      const scale = Math.max(fw / img.width, fh / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    } catch { /* plain frame */ }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(fx, fy, fw, fh, 48);
  ctx.stroke();

  // Call to action
  ctx.font = font(800, 58);
  const tw = ctx.measureText(input.cta).width + 120;
  ctx.fillStyle = VOLT;
  ctx.beginPath();
  ctx.roundRect((W - tw) / 2, fy + fh - 60, tw, 120, 60);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillText(input.cta, W / 2, fy + fh);

  // QR
  const qr = await loadImage(await QRCode.toDataURL(trackedUrl(input.url, "story"), { margin: 1, width: 300, color: { dark: INK, light: "#ffffff" } }));
  const qs = 240;
  const qx = (W - qs) / 2;
  const qy = 1560;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(qx - 18, qy - 18, qs + 36, qs + 36, 28);
  ctx.fill();
  ctx.drawImage(qr, qx, qy, qs, qs);
  ctx.fillStyle = "#c9ccdf";
  ctx.font = font(600, 34);
  ctx.fillText(input.scanLabel, W / 2, qy + qs + 70);

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/png"));
}

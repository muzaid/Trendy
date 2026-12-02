/**
 * Generates the demo video clips used by the development seed (packages/db/seed-media).
 * Requires ffmpeg with drawtext (FFMPEG_PATH or `ffmpeg` on PATH). The output is committed, so
 * other developers can seed without ffmpeg. These are motion-graphic placeholders, not real footage.
 *
 *   pnpm --filter @vybe/db media:generate
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { SEED_CLIPS } from "../src/seed-clips";
import { MORE_CLIPS } from "../src/seed-more-clips";
import { SEED_PRODUCTS } from "../src/seed-products";

const run = promisify(execFile);
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../seed-media");
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

const FONT_CANDIDATES = [
  "C:/Windows/Fonts/segoeuib.ttf",
  "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
];
const FONT_REG_CANDIDATES = ["C:/Windows/Fonts/segoeui.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"];

const ffPath = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:");
const ffText = (t: string) => t.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019");

async function main() {
  mkdirSync(OUT, { recursive: true });
  const bold = FONT_CANDIDATES.find(existsSync);
  const regular = FONT_REG_CANDIDATES.find(existsSync) ?? bold;
  if (!bold || !regular) throw new Error("No usable font found for drawtext");

  // Existing clips are kept (they are committed); pass --force to regenerate them all.
  const force = process.argv.includes("--force");
  for (const clip of [...SEED_CLIPS, ...MORE_CLIPS]) {
    const mp4 = join(OUT, `${clip.file}.mp4`);
    const jpg = join(OUT, `${clip.file}.jpg`);
    if (!force && existsSync(mp4) && existsSync(jpg)) continue;
    const [c0, c1, c2] = clip.colors;
    const filter = [
      `gradients=s=540x960:r=30:d=${clip.seconds}:c0=${c0}:c1=${c1}:c2=${c2}:nb_colors=3:speed=0.012:type=${clip.style}[bg]`,
      `[bg]vignette=PI/5,` +
        // eyebrow
        `drawtext=expansion=none:fontfile='${ffPath(regular)}':text='${ffText(clip.eyebrow.toUpperCase())}':fontsize=26:fontcolor=white@0.85:x=48:y=h*0.26:` +
        `alpha='min(1,max(0,(t-0.2)/0.6))',` +
        // title (two lines max)
        clip.title
          .map(
            (line, i) =>
              `drawtext=expansion=none:fontfile='${ffPath(bold)}':text='${ffText(line)}':fontsize=70:fontcolor=white:x=46:` +
              `y='h*0.30+${i * 80}+30*(1-min(1,max(0,(t-${0.4 + i * 0.15})/0.7)))':alpha='min(1,max(0,(t-${0.4 + i * 0.15})/0.7))':` +
              `shadowcolor=black@0.35:shadowx=0:shadowy=4`,
          )
          .join(",") +
        `,drawtext=expansion=none:fontfile='${ffPath(regular)}':text='${ffText(clip.subtitle)}':fontsize=25:fontcolor=white@0.9:x=48:y=h*0.30+${clip.title.length * 80 + 24}:` +
        `alpha='min(1,max(0,(t-1.2)/0.8))',` +
        `drawbox=x=48:y=ih*0.23:w='min(140,140*max(0,(t-0.1)/0.6))':h=6:color=${clip.accent}@1:t=fill,` +
        `fade=t=out:st=${clip.seconds - 0.6}:d=0.6`,
    ].join(";");
    console.log(`→ ${clip.file}`);
    await run(FFMPEG, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", `anullsrc=r=44100:cl=stereo`,
      "-filter_complex", `${filter}[v]`,
      "-map", "[v]", "-map", "0:a", "-shortest", "-t", String(clip.seconds),
      "-c:v", "libx264", "-preset", "medium", "-crf", "27", "-pix_fmt", "yuv420p", "-profile:v", "high",
      "-c:a", "aac", "-b:a", "32k", "-movflags", "+faststart", mp4,
    ], { windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
    await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-ss", "2.5", "-i", mp4, "-frames:v", "1", "-q:v", "4", jpg], { windowsHide: true });
  }
  // Product packshot placeholders: radial gradient, large product mark, brand eyebrow.
  for (const p of SEED_PRODUCTS) {
    const out = join(OUT, `product-${p.key}.jpg`);
    if (!force && existsSync(out)) continue;
    const [c0, c1] = p.colors;
    const brand = p.business.replace(/-/g, " ").toUpperCase();
    const filter =
      `gradients=s=800x800:d=1:c0=${c0}:c1=${c1}:nb_colors=2:type=radial:x0=280:y0=240:x1=800:y1=800[bg];` +
      `[bg]vignette=PI/6,` +
      `drawbox=x=(iw-360)/2:y=(ih-360)/2-20:w=360:h=360:color=white@0.12:t=fill,` +
      `drawbox=x=(iw-360)/2:y=(ih-360)/2-20:w=360:h=360:color=white@0.35:t=3,` +
      `drawtext=expansion=none:fontfile='${ffPath(bold)}':text='${ffText(p.mark)}':fontsize=150:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2-30:shadowcolor=black@0.3:shadowy=6,` +
      `drawtext=expansion=none:fontfile='${ffPath(regular)}':text='${ffText(brand)}':fontsize=26:fontcolor=white@0.85:x=(w-text_w)/2:y=h-110`;
    console.log(`→ product-${p.key}`);
    await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "nullsrc=s=800x800:d=1", "-filter_complex", `${filter}[v]`, "-map", "[v]", "-frames:v", "1", "-q:v", "3", out], { windowsHide: true });
  }
  writeFileSync(join(OUT, "README.md"), "Generated by `pnpm --filter @vybe/db media:generate` (ffmpeg motion graphics and packshot placeholders). Demo placeholders only — not real footage or product photography.\n");
  console.log(`Done: ${SEED_CLIPS.length + MORE_CLIPS.length} clips and ${SEED_PRODUCTS.length} product images in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

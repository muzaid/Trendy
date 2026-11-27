import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface ProbeResult {
  hasVideo: boolean;
  durationMs: number | null;
  width: number | null;
  height: number | null;
}

/**
 * Media processing adapter. Local: ffmpeg (if installed). Production: the video provider's
 * transcoding pipeline (adaptive renditions, thumbnails, captions) via webhooks.
 */
export interface MediaProcessor {
  readonly name: string;
  readonly available: boolean;
  probe(path: string): Promise<ProbeResult>;
  /** Extract a JPEG poster frame. Returns false if it could not. */
  poster(input: string, output: string): Promise<boolean>;
}

export function parseFfmpegInfo(stderr: string): ProbeResult {
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  const durationMs = d ? Math.round((Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 1000) : null;
  const videoLine = stderr.split("\n").find((l) => /Stream #\d+:\d+.*: Video:/.test(l));
  const dims = videoLine ? /,\s*(\d{2,5})x(\d{2,5})[\s,[]/.exec(videoLine) : null;
  let width = dims ? Number(dims[1]) : null;
  let height = dims ? Number(dims[2]) : null;
  // Phone footage is often stored landscape with a rotation flag.
  if (width && height && /rotation of -?90|rotate\s*:\s*-?90|displaymatrix: rotation of -?90/i.test(stderr)) [width, height] = [height, width];
  return { hasVideo: !!videoLine, durationMs, width, height };
}

export class FfmpegProcessor implements MediaProcessor {
  readonly name = "ffmpeg-local";
  readonly available: boolean;

  constructor(private readonly bin: string) {
    this.available = bin === "ffmpeg" || existsSync(bin);
  }

  async probe(path: string): Promise<ProbeResult> {
    try {
      // `ffmpeg -i` exits non-zero without an output file; the info we need is on stderr.
      await run(this.bin, ["-hide_banner", "-i", path], { timeout: 20_000, windowsHide: true });
    } catch (e) {
      const stderr = (e as { stderr?: string }).stderr;
      if (typeof stderr === "string") return parseFfmpegInfo(stderr);
      throw e;
    }
    return { hasVideo: false, durationMs: null, width: null, height: null };
  }

  async poster(input: string, output: string): Promise<boolean> {
    try {
      await run(
        this.bin,
        ["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.4", "-i", input, "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", output],
        { timeout: 30_000, windowsHide: true },
      );
      return existsSync(output);
    } catch {
      return false;
    }
  }
}

/** Used when ffmpeg is not installed: uploads still work, but without server-side duration checks or posters. */
export class NoopProcessor implements MediaProcessor {
  readonly name = "none";
  readonly available = false;
  async probe(): Promise<ProbeResult> {
    return { hasVideo: true, durationMs: null, width: null, height: null };
  }
  async poster() {
    return false;
  }
}

export async function detectProcessor(configured?: string): Promise<MediaProcessor> {
  const bin = configured?.trim() || "ffmpeg";
  try {
    await run(bin, ["-version"], { timeout: 5_000, windowsHide: true });
    return new FfmpegProcessor(bin);
  } catch {
    return new NoopProcessor();
  }
}

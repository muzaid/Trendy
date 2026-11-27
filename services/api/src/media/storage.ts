import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Object storage adapter. Local development writes to disk; production swaps in S3/R2/GCS
 * (presigned direct uploads + CDN) behind the same interface. See docs/integrations.md.
 */
export interface MediaStorage {
  readonly name: string;
  /** Stream `body` into `key`, aborting if it exceeds `maxBytes`. Returns size, sha256 and the first 64 bytes. */
  put(key: string, body: Readable, maxBytes: number): Promise<{ bytes: number; sha256: string; head: Buffer }>;
  read(key: string, range?: { start: number; end: number }): Readable;
  size(key: string): Promise<number>;
  /** Absolute local path when the backend is a filesystem (needed by the local ffmpeg processor). */
  localPath(key: string): string | null;
  remove(key: string): Promise<void>;
}

export class PayloadTooLargeError extends Error {}

export class LocalDiskStorage implements MediaStorage {
  readonly name = "local-disk";
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string) {
    if (!/^[a-z0-9/_.-]+$/i.test(key) || key.includes("..")) throw new Error("invalid storage key");
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error("invalid storage key");
    return p;
  }

  async put(key: string, body: Readable, maxBytes: number) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const hash = createHash("sha256");
    let bytes = 0;
    const headChunks: Buffer[] = [];
    let headLen = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (bytes > maxBytes) return cb(new PayloadTooLargeError(`File exceeds ${maxBytes} bytes`));
        if (headLen < 64) {
          headChunks.push(chunk.subarray(0, 64 - headLen));
          headLen += Math.min(chunk.length, 64 - headLen);
        }
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(body, meter, createWriteStream(p));
    } catch (e) {
      await rm(p, { force: true });
      throw e;
    }
    return { bytes, sha256: hash.digest("hex"), head: Buffer.concat(headChunks) };
  }

  read(key: string, range?: { start: number; end: number }) {
    return createReadStream(this.path(key), range);
  }

  async size(key: string) {
    return (await stat(this.path(key))).size;
  }

  localPath(key: string) {
    return this.path(key);
  }

  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
}

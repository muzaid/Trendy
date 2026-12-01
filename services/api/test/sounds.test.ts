/**
 * "Use this sound" and picked covers: a video can reuse a public video's sound (always credited to the original),
 * the sound page lists what was made with it, and a creator can choose their own cover image.
 */
import { mediaAssets } from "@vybe/db";
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

const SAMPLE_MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));
const SAMPLE_JPG = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/product-zaatar-blend.jpg"));

let ctx: TestCtx;
let maya: string;
let ben: string;
type Method = "GET" | "POST";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

async function uploadAs(cookie: string, body: Buffer, kind: "video" | "image", mime: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind, mimeType: mime, byteSize: body.length });
  const id = s.json().asset.id as string;
  const put = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": mime }, payload: body });
  expect(put.statusCode).toBe(200);
  return id;
}
async function post(cookie: string, extra: object = {}) {
  const mediaAssetId = await uploadAs(cookie, SAMPLE_MP4, "video", "video/mp4");
  const r = await req("POST", "/videos", cookie, { mediaAssetId, caption: "Testing sounds", ...extra });
  return r;
}

beforeAll(async () => {
  ctx = await setup({ processor: "detect" });
  maya = (await login(ctx.app, "maya@example.com")).cookie;
  ben = (await login(ctx.app, "ben@example.com")).cookie;
});
afterAll(async () => { await ctx.close(); });

describe("sounds", () => {
  it("credits every video's own sound, and reuse always points at the original", async () => {
    const original = (await post(maya)).json().video.id as string;
    const v = (await req("GET", `/videos/${original}`)).json().video;
    expect(v.sound).toMatchObject({ videoId: original, title: "Original sound" });

    const copy = await post(ben, { soundVideoId: original });
    expect(copy.statusCode).toBe(201);
    const copyId = copy.json().video.id as string;
    expect((await req("GET", `/videos/${copyId}`)).json().video.sound.videoId).toBe(original);

    // Reusing the copy's sound still credits the original.
    const copy2 = (await post(maya, { soundVideoId: copyId })).json().video.id as string;
    expect((await req("GET", `/videos/${copy2}`)).json().video.sound.videoId).toBe(original);

    const page = (await req("GET", `/sounds/${copyId}`)).json();
    expect(page.sound.videoId).toBe(original);
    expect(page.sound.uses).toBe(2);
    expect(page.videos.map((x: { id: string }) => x.id).sort()).toEqual([original, copyId, copy2].sort());
  });

  it("refuses sounds from videos the person can't watch", async () => {
    const priv = (await post(maya, { visibility: "private" })).json().video.id as string;
    expect((await post(ben, { soundVideoId: priv })).statusCode).toBe(400);
    expect((await req("GET", `/sounds/${priv}`)).statusCode).toBe(404);
    expect((await post(ben, { soundVideoId: "00000000-0000-4000-8000-000000000000" })).statusCode).toBe(400);
  });
});

describe("picked covers", () => {
  it("uses the creator's own cover image", async () => {
    const coverAssetId = await uploadAs(maya, SAMPLE_JPG, "image", "image/jpeg");
    const r = await post(maya, { coverAssetId });
    expect(r.statusCode).toBe(201);
    const v = (await req("GET", `/videos/${r.json().video.id}`)).json().video;
    expect(v.posterUrl).toBe(`/api/v1/media/${coverAssetId}/file`);
    expect((await req("GET", v.posterUrl.replace("/api/v1", ""))).statusCode).toBe(200); // public with the video
  });

  it("won't use someone else's image as a cover", async () => {
    const theirs = await uploadAs(ben, SAMPLE_JPG, "image", "image/jpeg");
    expect((await post(maya, { coverAssetId: theirs })).statusCode).toBe(400);
    const [a] = await ctx.handle.db.select().from(mediaAssets).where(eq(mediaAssets.id, theirs));
    expect(a?.status).toBe("ready");
  });
});

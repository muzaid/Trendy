import { businesses, moderationCases, videos } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMAILS, login, setup, type TestCtx } from "./helpers";

const SAMPLE_MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));

let ctx: TestCtx;
let layla: string, omar: string, jake: string, sofia: string, maya: string, ben: string, arjun: string;
let saffronId: string, northwindId: string, pixelId: string;

beforeAll(async () => {
  ctx = await setup({ processor: "detect" });
  [layla, omar, jake, sofia, maya, ben, arjun] = (
    await Promise.all([EMAILS.layla, EMAILS.omar, EMAILS.jake, EMAILS.sofia, EMAILS.maya, EMAILS.ben, EMAILS.arjun].map((e) => login(ctx.app, e)))
  ).map((r) => r.cookie) as [string, string, string, string, string, string, string];
  const all = await ctx.handle.db.select().from(businesses);
  saffronId = all.find((b) => b.slug === "saffron-and-salt")!.id;
  northwindId = all.find((b) => b.slug === "northwind-outdoor")!.id;
  pixelId = all.find((b) => b.slug === "pixel-forge")!.id;
});
afterAll(async () => { await ctx.close(); });

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

async function upload(cookie: string, body: Buffer, opts: { mime?: string; businessId?: string; sendMime?: string } = {}) {
  const mime = opts.mime ?? "video/mp4";
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "video", mimeType: mime, byteSize: body.length, businessId: opts.businessId });
  if (s.statusCode !== 201) return { session: s, put: null, assetId: null as string | null };
  const assetId = s.json().asset.id as string;
  const put = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${assetId}`, headers: { cookie, "content-type": opts.sendMime ?? mime }, payload: body });
  return { session: s, put, assetId };
}

async function publish(cookie: string, caption: string, extra: object = {}) {
  const { assetId, put } = await upload(cookie, SAMPLE_MP4, extra as { businessId?: string });
  expect(put?.statusCode).toBe(200);
  return req("POST", "/videos", cookie, { mediaAssetId: assetId, caption, ...extra });
}

describe("feed", () => {
  it("serves seeded, published, approved videos to anonymous visitors", async () => {
    const res = await req("GET", "/feed?tab=for_you&limit=20");
    expect(res.statusCode).toBe(200);
    const { data } = res.json();
    expect(data.length).toBeGreaterThanOrEqual(10);
    for (const v of data) {
      expect(v.status).toBe("published");
      expect(v.playbackUrl).toMatch(/^\/api\/v1\/media\/.+\/file$/);
      expect(v.viewer.liked).toBe(false);
    }
  });

  it("paginates ranked results without duplicates", async () => {
    const p1 = (await req("GET", "/feed?tab=trending&limit=5")).json();
    const p2 = (await req("GET", `/feed?tab=trending&limit=5&cursor=${p1.nextCursor}`)).json();
    const ids = [...p1.data, ...p2.data].map((v: { id: string }) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("Following requires login and only shows followed businesses", async () => {
    expect((await req("GET", "/feed?tab=following")).statusCode).toBe(401);
    await req("PUT", `/businesses/${northwindId}/follow`, ben);
    const followed = (await req("GET", "/me/following", ben)).json().data.map((b: { id: string }) => b.id);
    const { data } = (await req("GET", "/feed?tab=following&limit=20", ben)).json();
    expect(data.length).toBeGreaterThan(0);
    for (const v of data) expect(followed).toContain(v.business.id);
  });

  it("Local shows only the viewer's country", async () => {
    const { data } = (await req("GET", "/feed?tab=local&limit=20", layla)).json();
    expect(data.length).toBeGreaterThan(0);
    for (const v of data) expect(v.country).toBe("AE");
  });

  it("hides videos from suspended businesses", async () => {
    await ctx.handle.db.update(businesses).set({ status: "suspended" }).where(eq(businesses.id, pixelId));
    const { data } = (await req("GET", "/feed?tab=for_you&limit=20")).json();
    expect(data.some((v: { business: { id: string } | null }) => v.business?.id === pixelId)).toBe(false);
    await ctx.handle.db.update(businesses).set({ status: "active" }).where(eq(businesses.id, pixelId));
  });

  it("streams seeded media with HTTP range support", async () => {
    const v = (await req("GET", "/feed?limit=1")).json().data[0];
    const full = await ctx.app.inject({ method: "GET", url: v.playbackUrl });
    expect(full.statusCode).toBe(200);
    expect(full.headers["content-type"]).toBe("video/mp4");
    const part = await ctx.app.inject({ method: "GET", url: v.playbackUrl, headers: { range: "bytes=0-99" } });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toMatch(/^bytes 0-99\/\d+$/);
    expect(part.rawPayload.length).toBe(100);
    const bad = await ctx.app.inject({ method: "GET", url: v.playbackUrl, headers: { range: "bytes=999999999-" } });
    expect(bad.statusCode).toBe(416);
  });
});

describe("upload pipeline", () => {
  it("accepts a real MP4, probes it with ffmpeg (when installed) and extracts a poster", async () => {
    const { put } = await upload(maya, SAMPLE_MP4);
    expect(put!.statusCode).toBe(200);
    const asset = put!.json().asset;
    expect(asset.status).toBe("ready");
    if (ctx.services.processor.available) {
      expect(asset.durationMs).toBeGreaterThan(7000);
      expect(asset.width).toBe(540);
      expect(asset.height).toBe(960);
      expect(asset.posterUrl).toBeTruthy();
    }
  });

  it("rejects files whose bytes don't match the declared type", async () => {
    const fake = Buffer.from("<html><script>alert(1)</script></html>".padEnd(200, " "));
    const { put, assetId } = await upload(maya, fake);
    expect(put!.statusCode).toBe(400);
    const status = (await req("GET", `/media/${assetId}`, maya)).json().asset.status;
    expect(status).toBe("failed");
  });

  it("rejects oversize declarations, wrong content-type and unsupported types", async () => {
    const big = await req("POST", "/media/upload-sessions", maya, { kind: "video", mimeType: "video/mp4", byteSize: 500 * 1024 * 1024 });
    expect(big.statusCode).toBe(400);
    const exe = await req("POST", "/media/upload-sessions", maya, { kind: "video", mimeType: "application/x-msdownload", byteSize: 10 });
    expect(exe.statusCode).toBe(400);
    const { put } = await upload(maya, SAMPLE_MP4, { sendMime: "video/webm" });
    expect(put!.statusCode).toBe(400);
  });

  it("only the session owner can upload, and only once", async () => {
    const s = await req("POST", "/media/upload-sessions", maya, { kind: "video", mimeType: "video/mp4", byteSize: SAMPLE_MP4.length });
    const id = s.json().asset.id;
    const other = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie: ben, "content-type": "video/mp4" }, payload: SAMPLE_MP4 });
    expect(other.statusCode).toBe(404);
    const first = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie: maya, "content-type": "video/mp4" }, payload: SAMPLE_MP4 });
    expect(first.statusCode).toBe(200);
    const again = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie: maya, "content-type": "video/mp4" }, payload: SAMPLE_MP4 });
    expect(again.statusCode).toBe(409);
  });

  it("unpublished media is private to its owner", async () => {
    const { put } = await upload(maya, SAMPLE_MP4);
    const url = put!.json().asset.fileUrl;
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie: maya } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url, headers: { cookie: ben } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url })).statusCode).toBe(404);
  });
});

describe("publishing", () => {
  it("publishes a personal video that appears in the feed with parsed hashtags", async () => {
    const res = await publish(maya, "Quick reupholstered stool #diy #homedecor");
    expect(res.statusCode).toBe(201);
    const id = res.json().video.id;
    const v = (await req("GET", `/videos/${id}`)).json().video;
    expect(v.hashtags).toEqual(["diy", "homedecor"]);
    expect(v.creator.handle).toBe("maya.makes");
    // Now its media is publicly streamable.
    expect((await ctx.app.inject({ method: "GET", url: v.playbackUrl })).statusCode).toBe(200);
  });

  it("business publishing requires content.publish in that business", async () => {
    const ok = await publish(omar, "Lunch special today #dubaifood", { businessId: saffronId });
    expect(ok.statusCode).toBe(201);
    const s = await req("POST", "/media/upload-sessions", sofia, { kind: "video", mimeType: "video/mp4", byteSize: 1000, businessId: saffronId });
    expect(s.statusCode).toBe(404);
    const analyst = await req("POST", "/media/upload-sessions", arjun, { kind: "video", mimeType: "video/mp4", byteSize: 1000, businessId: pixelId });
    expect(analyst.statusCode).toBe(403);
  });

  it("can't attach someone else's upload or reuse an upload", async () => {
    const { assetId } = await upload(maya, SAMPLE_MP4);
    expect((await req("POST", "/videos", ben, { mediaAssetId: assetId, caption: "mine now" })).statusCode).toBe(404);
    expect((await req("POST", "/videos", maya, { mediaAssetId: assetId, caption: "first" })).statusCode).toBe(201);
    expect((await req("POST", "/videos", maya, { mediaAssetId: assetId, caption: "second" })).statusCode).toBe(400);
  });

  it("mock moderation rejects scam captions and holds flagged ones for review", async () => {
    const rejected = await publish(maya, "Huge crypto giveaway, DM me");
    expect(rejected.statusCode).toBe(400);
    const flagged = await publish(maya, "This miracle cure changed my life");
    expect(flagged.statusCode).toBe(201);
    expect(flagged.json().video.moderationStatus).toBe("flagged");
    const id = flagged.json().video.id;
    expect((await req("GET", `/videos/${id}`)).statusCode).toBe(404); // not public
    expect((await req("GET", `/videos/${id}`, maya)).json().preview).toBe(true); // owner preview
    const cases = await ctx.handle.db.select().from(moderationCases).where(and(eq(moderationCases.targetId, id), eq(moderationCases.source, "automated")));
    expect(cases).toHaveLength(1);
  });

  it("private and region-restricted videos are filtered server-side", async () => {
    const priv = (await publish(maya, "Just for me", { visibility: "private" })).json().video.id;
    expect((await req("GET", `/videos/${priv}`, ben)).statusCode).toBe(404);
    const br = (await publish(maya, "Brazil only promo", { allowedCountries: ["BR"] })).json().video.id;
    expect((await req("GET", `/videos/${br}`, ben)).statusCode).toBe(404); // ben is in the US
    expect((await req("GET", `/videos/${br}`, sofia)).statusCode).toBe(200); // sofia is in Brazil
  });

  it("followers-only business videos require following", async () => {
    const res = await publish(layla, "Members-only tasting menu", { businessId: saffronId, visibility: "followers" });
    const id = res.json().video.id;
    await req("DELETE", `/businesses/${saffronId}/follow`, ben);
    expect((await req("GET", `/videos/${id}`, ben)).statusCode).toBe(404);
    await req("PUT", `/businesses/${saffronId}/follow`, ben);
    expect((await req("GET", `/videos/${id}`, ben)).statusCode).toBe(200);
  });

  it("only the owner or a content manager can edit or delete", async () => {
    const id = (await publish(omar, "Editable #test", { businessId: saffronId })).json().video.id;
    expect((await req("PATCH", `/videos/${id}`, jake, { caption: "hijack" })).statusCode).toBe(404);
    expect((await req("PATCH", `/videos/${id}`, layla, { caption: "Edited by owner #updated" })).statusCode).toBe(200);
    expect((await req("GET", `/videos/${id}`)).json().video.hashtags).toEqual(["updated"]);
    expect((await req("DELETE", `/videos/${id}`, layla)).statusCode).toBe(204);
    expect((await req("GET", `/videos/${id}`)).statusCode).toBe(404);
  });
});

describe("social interactions", () => {
  let videoId: string;
  beforeAll(async () => {
    videoId = (await publish(maya, "Social test #social")).json().video.id;
  });

  it("likes and saves are idempotent toggles", async () => {
    expect((await req("PUT", `/videos/${videoId}/like`, ben)).json()).toEqual({ active: true, count: 1 });
    expect((await req("PUT", `/videos/${videoId}/like`, ben)).json()).toEqual({ active: true, count: 1 });
    expect((await req("DELETE", `/videos/${videoId}/like`, ben)).json()).toEqual({ active: false, count: 0 });
    expect((await req("DELETE", `/videos/${videoId}/like`, ben)).json()).toEqual({ active: false, count: 0 });
    await req("PUT", `/videos/${videoId}/save`, ben);
    const saved = (await req("GET", "/me/saved", ben)).json().data;
    expect(saved[0].id).toBe(videoId);
    expect(saved[0].viewer.saved).toBe(true);
  });

  it("requires login to like", async () => {
    expect((await req("PUT", `/videos/${videoId}/like`)).statusCode).toBe(401);
  });

  it("comments: create, reply, depth limit, author delete, owner hide", async () => {
    const c = await req("POST", `/videos/${videoId}/comments`, ben, { body: "Love this!" });
    expect(c.statusCode).toBe(201);
    const cid = c.json().comment.id;
    const r = await req("POST", `/videos/${videoId}/comments`, sofia, { body: "Same here", parentId: cid });
    expect(r.statusCode).toBe(201);
    expect((await req("POST", `/videos/${videoId}/comments`, ben, { body: "too deep", parentId: r.json().comment.id })).statusCode).toBe(400);
    const list = (await req("GET", `/videos/${videoId}/comments`)).json().data;
    expect(list[0].replies[0].body).toBe("Same here");
    expect((await req("GET", `/videos/${videoId}`)).json().video.counts.comments).toBe(2);

    expect((await req("DELETE", `/comments/${cid}`, sofia)).statusCode).toBe(404); // not author/owner
    expect((await req("DELETE", `/comments/${r.json().comment.id}`, maya)).statusCode).toBe(204); // video owner hides
    expect((await req("DELETE", `/comments/${cid}`, ben)).statusCode).toBe(204); // author deletes
    expect((await req("GET", `/videos/${videoId}/comments`)).json().data).toHaveLength(0);
    expect((await req("GET", `/videos/${videoId}`)).json().video.counts.comments).toBe(0);
  });

  it("validates and moderates comments", async () => {
    expect((await req("POST", `/videos/${videoId}/comments`, ben, { body: "   " })).statusCode).toBe(400);
    expect((await req("POST", `/videos/${videoId}/comments`, ben, { body: "x".repeat(501) })).statusCode).toBe(400);
    const flagged = await req("POST", `/videos/${videoId}/comments`, ben, { body: "click link in bio to win free money" });
    expect(flagged.statusCode).toBe(201);
    expect(flagged.json().notice).toMatch(/reviewed/);
    expect((await req("GET", `/videos/${videoId}/comments`)).json().data).toHaveLength(0);
  });

  it("counts qualified views (≥2s) only", async () => {
    await req("POST", `/videos/${videoId}/views`, undefined, { watchMs: 800, completed: false });
    expect((await req("GET", `/videos/${videoId}`)).json().video.counts.views).toBe(0);
    await req("POST", `/videos/${videoId}/views`, ben, { watchMs: 6000, completed: true });
    expect((await req("GET", `/videos/${videoId}`)).json().video.counts.views).toBe(1);
  });

  it("follow and unfollow update public counts", async () => {
    const before = (await req("GET", "/businesses/lumen-skin-lab", ben)).json().business;
    const f = await req("PUT", `/businesses/${before.id}/follow`, ben);
    expect(f.json().following).toBe(true);
    const after = (await req("GET", "/businesses/lumen-skin-lab", ben)).json().business;
    expect(after.viewer.following).toBe(true);
    expect(after.stats.followers).toBe(before.viewer.following ? before.stats.followers : before.stats.followers + 1);
    await req("DELETE", `/businesses/${before.id}/follow`, ben);
    expect((await req("GET", "/businesses/lumen-skin-lab", ben)).json().business.viewer.following).toBe(false);
  });

  it("reports are accepted once per reporter and target", async () => {
    const a = await req("POST", "/reports", ben, { targetType: "video", targetId: videoId, reason: "spam" });
    expect(a.statusCode).toBe(201);
    const b = await req("POST", "/reports", ben, { targetType: "video", targetId: videoId, reason: "spam" });
    expect(b.json().duplicate).toBe(true);
    expect((await req("POST", "/reports", ben, { targetType: "video", targetId: "00000000-0000-4000-8000-000000000000", reason: "spam" })).statusCode).toBe(404);
  });
});

describe("search & studio content", () => {
  it("finds videos by hashtag and businesses by name; wildcards are literal", async () => {
    const res = (await req("GET", "/search?q=%23dubaifood")).json();
    expect(res.videos.length).toBeGreaterThan(0);
    expect(res.hashtags[0].tag).toBe("dubaifood");
    const biz = (await req("GET", "/search?q=northwind&type=businesses")).json();
    expect(biz.businesses[0].slug).toBe("northwind-outdoor");
    const wild = (await req("GET", "/search?q=%25&type=businesses")).json();
    expect(wild.businesses).toHaveLength(0);
  });

  it("trending hashtags are returned", async () => {
    const { data } = (await req("GET", "/trends/hashtags")).json();
    expect(data.length).toBeGreaterThan(3);
  });

  it("studio content is tenant-scoped and includes drafts", async () => {
    const own = await req("GET", `/businesses/${saffronId}/content`, layla);
    expect(own.statusCode).toBe(200);
    expect(own.json().data.length).toBeGreaterThan(2);
    expect(own.json().data[0].last28d).toBeDefined();
    expect((await req("GET", `/businesses/${saffronId}/content`, jake)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${pixelId}/content`, arjun)).statusCode).toBe(200); // analyst read access
  });

  it("drafts stay out of the feed until published", async () => {
    const { assetId } = await upload(layla, SAMPLE_MP4, { businessId: saffronId });
    const draft = (await req("POST", "/videos", layla, { mediaAssetId: assetId, businessId: saffronId, caption: "Draft #secretmenu", publish: false })).json().video;
    expect(draft.status).toBe("draft");
    expect((await req("GET", "/search?q=secretmenu")).json().videos).toHaveLength(0);
    await req("PATCH", `/videos/${draft.id}`, layla, { status: "published" });
    const [row] = await ctx.handle.db.select().from(videos).where(eq(videos.id, draft.id));
    expect(row!.moderationStatus).toBe("approved");
    expect((await req("GET", "/search?q=secretmenu")).json().videos).toHaveLength(1);
  });
});

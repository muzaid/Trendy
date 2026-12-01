/**
 * Milestone 7 — report → decision flow, enforcement & strikes, appeals, staff MFA & step-up, policy engine,
 * stories, live and ads.
 */
import {
  adCampaigns, auditLogs, businesses, comments, enforcementActions, liveEvents, mediaAssets, notifications, products, sessions, stories, userMfa, users, videos,
} from "@vybe/db";
import { and, desc, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { currentStep, totpAt } from "../src/lib/totp";
import { cookieFrom, login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const c = {} as Record<"layla" | "jake" | "lena" | "noor" | "ben" | "maya" | "tom" | "sofia" | "felix" | "mod" | "admin" | "omar" | "priya", string>;
const ids = {} as Record<keyof typeof c, string>;
let saffron: string, northwind: string, pixel: string, lumen: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;
const decide = (cookie: string, targetType: string, targetId: string, action: string) =>
  req("POST", "/admin/moderation/decide", cookie, { targetType, targetId, action, policy: "Community guidelines", note: "Reviewed against our community guidelines." });

beforeAll(async () => {
  ctx = await setup();
  const emails = {
    layla: "layla@saffronandsalt.example", jake: "jake@northwindoutdoor.example", lena: "lena@pixelforge.example", noor: "noor@example.com", ben: "ben@example.com",
    maya: "maya@example.com", tom: "tom@example.com", sofia: "sofia@example.com", felix: "felix@example.com", mod: "trust@vybe.example", admin: "ops@vybe.example",
    omar: "omar@saffronandsalt.example", priya: "priya@lumenskin.example",
  };
  for (const [k, email] of Object.entries(emails)) {
    const r = await login(ctx.app, email);
    c[k as keyof typeof c] = r.cookie;
    ids[k as keyof typeof c] = r.me.id;
  }
  const bs = await db().select().from(businesses);
  const s = (slug: string) => bs.find((b) => b.slug === slug)!.id;
  saffron = s("saffron-and-salt"); northwind = s("northwind-outdoor"); pixel = s("pixel-forge"); lumen = s("lumen-skin-lab");
});
afterAll(async () => { await ctx.close(); });

describe("report → decision flow", () => {
  let videoId: string;
  beforeAll(async () => {
    [{ id: videoId }] = await db().select({ id: videos.id }).from(videos).where(and(eq(videos.businessId, pixel), eq(videos.status, "published"))).limit(1) as [{ id: string }];
  });

  it("reports land in a prioritised staff-only queue", async () => {
    expect((await req("POST", "/reports", c.sofia, { targetType: "video", targetId: videoId, reason: "minor_safety", details: "Test report" })).statusCode).toBe(201);
    expect((await req("GET", "/admin/moderation", c.ben)).statusCode).toBe(404);
    const q = (await req("GET", "/admin/moderation", c.mod)).json();
    expect(q.data[0]).toMatchObject({ targetType: "video", targetId: videoId }); // child safety goes first
    expect(q.data[0].actions).toContain("remove");
  });

  it("decisions are validated, enforced, audited, explained and appealable", async () => {
    expect((await decide(c.mod, "video", videoId, "suspend_business")).statusCode).toBe(200); // business-level action is allowed on videos
    // Undo for the rest of this test: reinstate the business.
    await db().update(businesses).set({ status: "active" }).where(eq(businesses.id, pixel));
    expect((await req("POST", "/reports", c.noor, { targetType: "video", targetId: videoId, reason: "spam" })).statusCode).toBe(201);
    expect((await req("POST", "/admin/moderation/decide", c.mod, { targetType: "comment", targetId: videoId, action: "approve", policy: "x policy", note: "Not valid for comments." })).statusCode).toBe(400);
    const r = await decide(c.mod, "video", videoId, "remove");
    expect(r.statusCode).toBe(200);
    const [v] = await db().select().from(videos).where(eq(videos.id, videoId));
    expect(v!.moderationStatus).toBe("rejected");
    expect((await req("GET", `/videos/${videoId}`)).statusCode).toBe(404);
    const [e] = await db().select().from(enforcementActions).where(eq(enforcementActions.id, r.json().enforcementId));
    expect(e).toMatchObject({ action: "remove", strike: true, decidedBy: ids.mod });
    expect(await db().select().from(auditLogs).where(eq(auditLogs.action, "moderation.remove"))).toHaveLength(1);
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, ids.lena), eq(notifications.type, "security.enforcement")))).not.toHaveLength(0);
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, ids.noor), eq(notifications.type, "report.reviewed")))).toHaveLength(1);
    const mine = (await req("GET", "/me/enforcement", c.lena)).json();
    expect(mine.data.find((x: { id: string }) => x.id === e!.id).canAppeal).toBe(true);
  });
});

describe("repeat offenders", () => {
  it("three strikes restrict the account automatically; restricted accounts can't comment", async () => {
    const [vid] = await db().select().from(videos).where(eq(videos.status, "published")).limit(1);
    for (let i = 0; i < 3; i++) {
      const [cm] = await db().insert(comments).values({ videoId: vid!.id, userId: ids.felix, body: `spam ${i}` }).returning();
      await req("POST", "/reports", c.ben, { targetType: "comment", targetId: cm!.id, reason: "spam" });
      const r = await decide(c.mod, "comment", cm!.id, "remove");
      if (i === 2) expect(r.json().escalated).toContain("restrict_account");
    }
    const [u] = await db().select().from(users).where(eq(users.id, ids.felix));
    expect(u!.status).toBe("restricted");
    expect((await req("POST", `/videos/${vid!.id}/comments`, c.felix, { body: "hello" })).statusCode).toBe(403);
    const auto = await db().select().from(enforcementActions).where(and(eq(enforcementActions.subjectUserId, ids.felix), eq(enforcementActions.automatic, true)));
    expect(auto).toHaveLength(1);
  });
});

describe("appeals", () => {
  it("a different moderator reviews; overturning restores content and removes the strike", async () => {
    const [vid] = await db().select().from(videos).where(eq(videos.status, "published")).limit(1);
    const [cm] = await db().insert(comments).values({ videoId: vid!.id, userId: ids.sofia, body: "Great recipe, link in bio" }).returning();
    await req("POST", "/reports", c.ben, { targetType: "comment", targetId: cm!.id, reason: "spam" });
    const { enforcementId } = (await decide(c.mod, "comment", cm!.id, "remove")).json();
    expect((await req("POST", `/enforcement/${enforcementId}/appeal`, c.ben, { statement: "This isn't even my comment but I disagree." })).statusCode).toBe(404);
    expect((await req("POST", `/enforcement/${enforcementId}/appeal`, c.sofia, { statement: "too short" })).statusCode).toBe(400);
    const ap = await req("POST", `/enforcement/${enforcementId}/appeal`, c.sofia, { statement: "I was recommending my own cooking video, not selling anything." });
    expect(ap.statusCode).toBe(201);
    expect((await req("POST", `/enforcement/${enforcementId}/appeal`, c.sofia, { statement: "Second try at appealing the same thing again." })).statusCode).toBe(409);
    const appealId = ap.json().appeal.id;
    expect((await req("POST", `/admin/appeals/${appealId}/decide`, c.mod, { outcome: "overturned", note: "Looks fine on review." })).statusCode).toBe(409); // own decision
    expect((await req("POST", `/admin/appeals/${appealId}/decide`, c.admin, { outcome: "overturned", note: "Context shows a genuine recommendation." })).json().status).toBe("overturned");
    const [after] = await db().select().from(comments).where(eq(comments.id, cm!.id));
    expect(after!.status).toBe("visible");
    const [e] = await db().select().from(enforcementActions).where(eq(enforcementActions.id, enforcementId));
    expect(e!.reversedAt).not.toBeNull();
    expect((await req("GET", "/me/enforcement", c.sofia)).json().strikes).toBe(0);
  });

  it("the seeded appeal (moderator's decision) can be decided by the admin", async () => {
    const list = (await req("GET", "/admin/appeals", c.admin)).json().data;
    const seeded = list.find((a: { appellant: { handle: string } }) => a.appellant.handle === "maya.makes");
    expect(seeded).toBeTruthy();
    expect((await req("POST", `/admin/appeals/${seeded.id}/decide`, c.admin, { outcome: "upheld", note: "The comment directs people to another offer." })).json().status).toBe("upheld");
  });
});

describe("policy engine", () => {
  it("only admins can change policy; changes are versioned and enforced immediately", async () => {
    const body = { countryCode: "AE", featureKey: "stories", enabled: false, notes: "Paused pending legal review (TEST-1)" };
    expect((await req("POST", "/admin/policies", c.mod, body)).statusCode).toBe(403);
    expect((await req("POST", "/admin/policies", c.admin, body)).json().policy.policyVersion).toBe(2);
    const [img] = await db().select().from(mediaAssets).where(and(eq(mediaAssets.businessId, saffron), eq(mediaAssets.kind, "image"))).limit(1);
    expect((await req("POST", `/businesses/${saffron}/stories`, c.layla, { mediaAssetId: img!.id })).statusCode).toBe(403);
    expect((await req("GET", "/stories", c.noor)).json().available).toBe(false); // AE viewer
    const hist = (await req("GET", "/admin/policies/history?country=AE&feature=stories", c.mod)).json().data;
    expect(hist.map((h: { version: number }) => h.version)).toEqual([2, 1]);
    await req("POST", "/admin/policies", c.admin, { ...body, enabled: true, notes: "Re-enabled after review (TEST-1)" });
    expect((await req("POST", `/businesses/${saffron}/stories`, c.layla, { mediaAssetId: img!.id })).statusCode).toBe(201);
  });
});

describe("MFA", () => {
  const code = (secret: string, offset = 0) => totpAt(secret, currentStep() + offset);

  it("enrols with an authenticator, requires it at login, rejects replays, and accepts a recovery code once", async () => {
    const s = (await req("POST", "/me/mfa/setup", c.jake)).json();
    expect(s.otpauthUrl).toContain("otpauth://totp/");
    expect((await req("POST", "/me/mfa/enable", c.jake, { code: "000000" })).statusCode).toBe(400);
    const en = await req("POST", "/me/mfa/enable", c.jake, { code: code(s.secret) });
    expect(en.statusCode).toBe(200);
    const recovery = en.json().recoveryCodes as string[];
    expect(recovery).toHaveLength(8);
    const [stored] = await db().select().from(userMfa).where(eq(userMfa.userId, ids.jake));
    expect(stored!.secretCiphertext).not.toContain(s.secret);

    const first = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "jake@northwindoutdoor.example", password: "VybeDemo2026!" } });
    expect(first.json().mfaRequired).toBe(true);
    expect(first.headers["set-cookie"]).toBeUndefined();
    expect((await req("POST", "/auth/mfa", undefined, { challenge: first.json().challenge, code: code(s.secret) })).statusCode).toBe(400); // same step already used at enable
    const ok = await req("POST", "/auth/mfa", undefined, { challenge: first.json().challenge, code: code(s.secret, 1) });
    expect(ok.statusCode).toBe(200);
    c.jake = cookieFrom(ok);
    expect((await req("POST", "/auth/mfa", undefined, { challenge: first.json().challenge, code: code(s.secret, 1) })).statusCode).toBe(401); // challenge single-use

    const second = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "jake@northwindoutdoor.example", password: "VybeDemo2026!" } });
    const viaRecovery = await req("POST", "/auth/mfa", undefined, { challenge: second.json().challenge, code: recovery[0]! });
    expect(viaRecovery.json()).toMatchObject({ recoveryCodeUsed: true, recoveryCodesLeft: 7 });
    const third = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "jake@northwindoutdoor.example", password: "VybeDemo2026!" } });
    expect((await req("POST", "/auth/mfa", undefined, { challenge: third.json().challenge, code: recovery[0]! })).statusCode).toBe(400);
  });

  it("step-up: sensitive actions need a recent code when MFA is on", async () => {
    await db().update(sessions).set({ mfaVerifiedAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(sessions.userId, ids.jake));
    const draft = { type: "new_product", title: "Restock alert", body: "The 3L shell is back in every size.", audience: { kind: "subscribers" } };
    const r = await req("POST", `/businesses/${northwind}/broadcasts`, c.jake, draft);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("step_up_required");
    const [m] = await db().select().from(userMfa).where(eq(userMfa.userId, ids.jake));
    void m;
  });

  it("staff need MFA when it's required", async () => {
    const strict = await setup({ env: { REQUIRE_STAFF_MFA: "true" } });
    try {
      const mod = (await login(strict.app, "trust@vybe.example")).cookie;
      const r = await strict.app.inject({ method: "GET", url: "/api/v1/admin/moderation", headers: { cookie: mod } });
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("mfa_required");
      const s = (await strict.app.inject({ method: "POST", url: "/api/v1/me/mfa/setup", headers: { cookie: mod } })).json();
      await strict.app.inject({ method: "POST", url: "/api/v1/me/mfa/enable", headers: { cookie: mod }, payload: { code: totpAt(s.secret, currentStep()) } });
      expect((await strict.app.inject({ method: "GET", url: "/api/v1/admin/moderation", headers: { cookie: mod } })).statusCode).toBe(200);
      expect((await strict.app.inject({ method: "POST", url: "/api/v1/me/mfa/disable", headers: { cookie: mod }, payload: { code: totpAt(s.secret, currentStep() + 1) } })).statusCode).toBe(409);
    } finally { await strict.close(); }
  });
});

describe("stories", () => {
  it("post with stickers, show in the rail, count unique views, expire after 24h", async () => {
    const [img] = await db().select().from(mediaAssets).where(and(eq(mediaAssets.businessId, saffron), eq(mediaAssets.kind, "image"))).limit(1);
    const [foreign] = await db().select().from(products).where(eq(products.businessId, northwind)).limit(1);
    expect((await req("POST", `/businesses/${saffron}/stories`, c.layla, { mediaAssetId: img!.id, sticker: { kind: "product", productId: foreign!.id } })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${saffron}/stories`, c.layla, { mediaAssetId: img!.id, caption: "Today's special", sticker: { kind: "link", path: "/b/saffron-and-salt" } });
    expect(r.statusCode).toBe(201);
    const id = r.json().story.id;
    const rail = (await req("GET", "/stories", c.ben)).json();
    const group = rail.data.find((g: { business: { slug: string } }) => g.business.slug === "saffron-and-salt");
    expect(group.stories.some((s: { id: string }) => s.id === id)).toBe(true);
    await req("POST", `/stories/${id}/view`, c.ben);
    await req("POST", `/stories/${id}/view`, c.ben);
    expect((await db().select().from(stories).where(eq(stories.id, id)))[0]!.views).toBe(1);
    await db().update(stories).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(stories.id, id));
    expect(JSON.stringify((await req("GET", "/stories", c.ben)).json())).not.toContain(id);
    expect((await req("POST", `/businesses/${saffron}/stories`, c.omar, { mediaAssetId: img!.id })).statusCode).toBe(201); // content editor can post
  });

  it("serves a live story's media to everyone, and only while the story is live", async () => {
    // A fresh upload used by nothing but the story, so no other public rule applies.
    const jpg = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/product-zaatar-blend.jpg"));
    const up = (await req("POST", "/media/upload-sessions", c.layla, { kind: "image", mimeType: "image/jpeg", byteSize: jpg.length, businessId: saffron })).json();
    await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${up.asset.id}`, headers: { cookie: c.layla, "content-type": "image/jpeg" }, payload: jpg });
    const file = (cookie?: string) => req("GET", `/media/${up.asset.id}/file`, cookie);
    expect((await file()).statusCode).toBe(404); // not yet in a story
    expect((await file(c.layla)).statusCode).toBe(200); // the business team always can

    const id = (await req("POST", `/businesses/${saffron}/stories`, c.layla, { mediaAssetId: up.asset.id })).json().story.id;
    expect((await file()).statusCode).toBe(200); // anonymous visitor
    expect((await file(c.ben)).statusCode).toBe(200); // signed-in viewer

    await db().update(stories).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(stories.id, id));
    expect((await file(c.ben)).statusCode).toBe(404); // expired
    await db().update(stories).set({ expiresAt: new Date(Date.now() + 3_600_000), status: "deleted" }).where(eq(stories.id, id));
    expect((await file(c.ben)).statusCode).toBe(404); // deleted
  });
});

describe("live", () => {
  let id: string;
  it("schedules, goes live (mock provider), notifies subscribers and moderates chat", async () => {
    await req("PUT", `/businesses/${saffron}/subscription`, c.ben, { subscribed: true });
    const r = await req("POST", `/businesses/${saffron}/live`, c.layla, { title: "Late-night spice talk", scheduledAt: new Date(Date.now() + 60_000).toISOString(), ageRestricted: true });
    expect(r.statusCode).toBe(201);
    id = r.json().event.id;
    const start = await req("POST", `/live/${id}/start`, c.layla);
    expect(start.json().ingest.mock).toBe(true);
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, ids.ben), eq(notifications.dedupeKey, `live:${id}`)))).toHaveLength(1);

    expect((await req("GET", `/live/${id}`, c.tom)).statusCode).toBe(403); // 18+ event, 15-year-old
    expect((await req("GET", `/live/${id}`)).statusCode).toBe(401);
    const room = (await req("GET", `/live/${id}`, c.ben)).json();
    expect(room.event).toMatchObject({ status: "live", simulated: true });
    expect(room.event.playbackUrl).toBeTruthy();

    await req("PATCH", `/live/${id}/settings`, c.layla, { slowModeSeconds: 30, blockedKeywords: ["Giveaway"] });
    expect((await req("PATCH", `/live/${id}/settings`, c.ben, { slowModeSeconds: 0 })).statusCode).toBe(404);
    expect((await req("POST", `/live/${id}/chat`, c.ben, { body: "Join my giveaway!" })).statusCode).toBe(400);
    expect((await req("POST", `/live/${id}/chat`, c.ben, { body: "Hello from the US" })).statusCode).toBe(201);
    expect((await req("POST", `/live/${id}/chat`, c.ben, { body: "Again" })).statusCode).toBe(409); // slow mode
    const msgs = (await req("GET", `/live/${id}/chat`, c.layla)).json().data;
    expect(msgs[0].author.userId).toBe(ids.ben); // moderators see who wrote it
    await req("POST", `/live/${id}/timeout`, c.layla, { userId: ids.ben, minutes: 5 });
    expect((await req("POST", `/live/${id}/chat`, c.ben, { body: "Am I muted?" })).statusCode).toBe(403);
    expect((await req("GET", `/live/${id}/chat`, c.noor)).json().data).toHaveLength(0); // timed-out user's recent messages removed
  });

  it("staff can emergency-stop a stream; chat closes", async () => {
    expect((await req("POST", `/live/${id}/emergency-stop`, c.ben, { reason: "Not my stream" })).statusCode).toBe(404);
    expect((await req("POST", `/live/${id}/emergency-stop`, c.mod, { reason: "Safety concern reported" })).json().event.status).toBe("stopped");
    expect((await req("POST", `/live/${id}/chat`, c.noor, { body: "hi" })).statusCode).toBe(409);
    const [e] = await db().select().from(liveEvents).where(eq(liveEvents.id, id));
    expect(e!.stoppedBy).toBe(ids.mod);
  });
});

describe("ads", () => {
  it("only verified businesses outside restricted categories can advertise", async () => {
    const [v] = await db().select().from(videos).where(eq(videos.businessId, lumen)).limit(1);
    const body = { name: "Glow", objective: "views", videoId: v!.id, currency: "GBP", budget: "50", startAt: new Date().toISOString(), endAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), countries: ["GB"] };
    expect((await req("POST", `/businesses/${lumen}/ads`, c.priya, body)).statusCode).toBe(403); // verification pending
  });

  it("reviewed campaigns deliver labelled placements to eligible adults, within caps and budget", async () => {
    // Pause the seeded Northwind ad so this campaign is the only candidate.
    await db().update(adCampaigns).set({ status: "paused" }).where(eq(adCampaigns.businessId, northwind));
    const [v] = await db().select().from(videos).where(and(eq(videos.businessId, saffron), eq(videos.status, "published"))).limit(1);
    const body = { name: "Brunch", objective: "views", videoId: v!.id, currency: "USD", budget: "20", startAt: new Date(Date.now() - 60_000).toISOString(), endAt: new Date(Date.now() + 86_400_000).toISOString(), countries: ["US"] };
    expect((await req("POST", `/businesses/${saffron}/ads`, c.layla, { ...body, budget: "1" })).statusCode).toBe(400); // below minimum
    const created = await req("POST", `/businesses/${saffron}/ads`, c.layla, body);
    expect(created.statusCode).toBe(201);
    const adId = created.json().campaign.id;
    expect((await req("POST", `/admin/ads/${adId}/review`, c.mod, { decision: "reject", note: "" })).statusCode).toBe(400);
    expect((await req("POST", `/admin/ads/${adId}/review`, c.mod, { decision: "approve" })).json().status).toBe("active");

    const sponsoredIn = async (cookie: string) => ((await req("GET", "/feed?tab=for_you&limit=8", cookie)).json().data as { sponsored?: { campaignId: string } }[]).filter((x) => x.sponsored);
    const first = await sponsoredIn(c.ben);
    expect(first).toHaveLength(1);
    expect(first[0]!.sponsored!.campaignId).toBe(adId);
    expect(await sponsoredIn(c.tom)).toHaveLength(0); // minor
    expect(await sponsoredIn(c.noor)).toHaveLength(0); // AE not targeted
    await sponsoredIn(c.ben); await sponsoredIn(c.ben);
    expect(await sponsoredIn(c.ben)).toHaveLength(0); // 3 per day frequency cap
    await req("POST", `/ads/${adId}/click`, c.ben); await req("POST", `/ads/${adId}/click`, c.ben);
    const [camp] = await db().select().from(adCampaigns).where(eq(adCampaigns.id, adId));
    expect(camp).toMatchObject({ impressions: 3, clicks: 1, spentMilli: 1500 });

    await db().update(adCampaigns).set({ spentMilli: 2000 * 1000 }).where(eq(adCampaigns.id, adId));
    expect(await sponsoredIn(c.maya)).toHaveLength(0); // budget spent
    expect((await db().select().from(adCampaigns).where(eq(adCampaigns.id, adId)))[0]!.status).toBe("completed");
    const lib = (await req("GET", "/ads/library?country=US")).json().data;
    expect(lib.some((x: { id: string }) => x.id === adId)).toBe(true);
    expect(JSON.stringify(lib)).not.toContain(ids.ben);
    void desc;
  });
});

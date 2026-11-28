import { businessFollows, businesses, competitions, mediaAssets, products, stories, storyViews, type Story } from "@vybe/db";
import { formatMoney, STORY_TTL_HOURS, storySchema } from "@vybe/domain";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { forbidden, invalid, notFound } from "../lib/errors";
import { mediaUrl } from "../lib/media-url";
import { featurePolicy, requireFeature } from "../lib/policy";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });

/** 24-hour business stories with product, competition or link stickers. */
export const storyRoutes: ModulePlugin = async (app, { db, services }) => {
  async function viewerAllowed(req: AnyRequest) {
    const v = req.user;
    if (!v) return true; // anonymous visitors see public stories (country unknown → no country gate)
    return (await featurePolicy(db, "stories", v.country)).allowed;
  }

  async function hydrate(rows: Story[]) {
    if (!rows.length) return [];
    const assets = await db.select().from(mediaAssets).where(inArray(mediaAssets.id, rows.map((r) => r.mediaAssetId)));
    const productIds = rows.map((r) => (r.sticker as { productId?: string } | null)?.productId).filter((x): x is string => !!x);
    const compIds = rows.map((r) => (r.sticker as { competitionId?: string } | null)?.competitionId).filter((x): x is string => !!x);
    const [ps, cs] = await Promise.all([
      productIds.length ? db.select().from(products).where(inArray(products.id, productIds)) : Promise.resolve([]),
      compIds.length ? db.select().from(competitions).where(inArray(competitions.id, compIds)) : Promise.resolve([]),
    ]);
    return rows.map((s) => {
      const a = assets.find((x) => x.id === s.mediaAssetId);
      const st = s.sticker as { kind: string; productId?: string; competitionId?: string; path?: string } | null;
      let sticker = null;
      if (st?.kind === "product") {
        const p = ps.find((x) => x.id === st.productId);
        if (p && p.status === "active" && p.policyStatus === "approved") sticker = { kind: "product", label: p.title, sub: (p.minPriceMinor != null ? formatMoney(p.minPriceMinor, p.currency) : null), link: `/p/${p.id}` };
      } else if (st?.kind === "competition") {
        const c = cs.find((x) => x.id === st.competitionId);
        if (c && ["scheduled", "active", "submission_closed", "judging", "finalized"].includes(c.status)) sticker = { kind: "competition", label: c.title, sub: "Competition", link: `/c/${c.id}` };
      } else if (st?.kind === "link" && st.path) sticker = { kind: "link", label: "Learn more", sub: null, link: st.path };
      return {
        id: s.id, caption: s.caption, createdAt: s.createdAt, expiresAt: s.expiresAt, views: s.views,
        media: { kind: a?.kind ?? "image", url: mediaUrl(s.mediaAssetId), posterUrl: a?.posterAssetId ? mediaUrl(a.posterAssetId) : null },
        sticker,
      };
    });
  }

  app.post("/businesses/:id/stories", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } }, schema: { tags: ["stories"], params: idParam, body: storySchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "content.publish");
    if (access.business.status !== "active") throw forbidden("Your business can't post right now.");
    await requireFeature(db, "stories", access.business.country);
    const [a] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.body.mediaAssetId)).limit(1);
    if (!a || a.businessId !== access.businessId || a.status !== "ready" || (a.kind !== "image" && a.kind !== "video")) throw invalid("Choose a finished image or video upload from your business.");
    const st = req.body.sticker;
    if (st?.kind === "product") {
      const [p] = await db.select().from(products).where(and(eq(products.id, st.productId), eq(products.businessId, access.businessId), eq(products.status, "active")));
      if (!p) throw invalid("Choose one of your live products.");
    }
    if (st?.kind === "competition") {
      const [c] = await db.select().from(competitions).where(and(eq(competitions.id, st.competitionId), eq(competitions.businessId, access.businessId)));
      if (!c || ["draft", "review_pending", "cancelled"].includes(c.status)) throw invalid("Choose one of your published competitions.");
    }
    if (req.body.caption) {
      const v = await services.moderation.reviewText(req.body.caption);
      if (v.status !== "approved") throw invalid("This caption goes against our community guidelines. Edit it and try again.");
    }
    const now = new Date();
    const [s] = await db.insert(stories).values({
      businessId: access.businessId, createdBy: req.user!.id, mediaAssetId: a.id, caption: req.body.caption, sticker: st as Record<string, unknown> | null,
      createdAt: now, expiresAt: new Date(now.getTime() + STORY_TTL_HOURS * 3_600_000),
    }).returning();
    await audit(db, req, { action: "story.published", targetType: "story", targetId: s!.id, businessId: access.businessId });
    return reply.status(201).send({ story: (await hydrate([s!]))[0] });
  });

  app.delete("/stories/:id", { schema: { tags: ["stories"], params: idParam } }, async (req, reply) => {
    const [s] = await db.select().from(stories).where(eq(stories.id, req.params.id)).limit(1);
    if (!s) throw notFound("Story");
    await requireBusinessAccess(db, req, s.businessId, "content.manage");
    await db.update(stories).set({ status: "deleted" }).where(eq(stories.id, s.id));
    return reply.status(204).send();
  });

  /** Stories rail: active stories grouped by business, followed businesses first, unseen first. */
  app.get("/stories", { schema: { tags: ["stories"] } }, async (req) => {
    if (!(await viewerAllowed(req))) return { data: [], available: false };
    const now = new Date();
    const rows = await db.select({ s: stories, b: businesses }).from(stories).innerJoin(businesses, eq(businesses.id, stories.businessId))
      .where(and(eq(stories.status, "active"), gt(stories.expiresAt, now), eq(businesses.status, "active"))).orderBy(desc(stories.createdAt)).limit(200);
    const followed = req.user ? new Set((await db.select({ id: businessFollows.businessId }).from(businessFollows).where(eq(businessFollows.userId, req.user.id))).map((f) => f.id)) : new Set<string>();
    const seen = req.user && rows.length ? new Set((await db.select({ id: storyViews.storyId }).from(storyViews).where(and(eq(storyViews.viewerKey, req.user.id), inArray(storyViews.storyId, rows.map((r) => r.s.id))))).map((v) => v.id)) : new Set<string>();
    const groups = new Map<string, { business: typeof rows[number]["b"]; items: Story[] }>();
    for (const r of rows) {
      const g = groups.get(r.b.id) ?? { business: r.b, items: [] };
      g.items.push(r.s);
      groups.set(r.b.id, g);
    }
    const data = [];
    for (const g of groups.values()) {
      const items = (await hydrate(g.items.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()))).map((s) => ({ ...s, seen: seen.has(s.id) }));
      data.push({
        business: { id: g.business.id, name: g.business.name, slug: g.business.slug, logoUrl: g.business.logoUrl, verified: g.business.verificationStatus === "verified" },
        followed: followed.has(g.business.id), allSeen: items.every((s) => s.seen), stories: items,
      });
    }
    data.sort((a, b) => Number(a.allSeen) - Number(b.allSeen) || Number(b.followed) - Number(a.followed));
    return { data: data.slice(0, 30), available: true };
  });

  app.post("/stories/:id/view", { config: { rateLimit: { max: 240, timeWindow: "1 minute" } }, schema: { tags: ["stories"], params: idParam } }, async (req, reply) => {
    const u = requireUser(req);
    const [s] = await db.select().from(stories).where(and(eq(stories.id, req.params.id), eq(stories.status, "active"), gt(stories.expiresAt, new Date()))).limit(1);
    if (!s) throw notFound("Story");
    const added = await db.insert(storyViews).values({ storyId: s.id, viewerKey: u.id }).onConflictDoNothing().returning();
    if (added.length) await db.update(stories).set({ views: sql`${stories.views} + 1` }).where(eq(stories.id, s.id));
    return reply.status(202).send({ ok: true });
  });

  /** Studio: current and recent (7 days) stories with views. */
  app.get("/businesses/:id/stories", { schema: { tags: ["stories"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const rows = await db.select().from(stories)
      .where(and(eq(stories.businessId, access.businessId), inArray(stories.status, ["active", "removed"]), gt(stories.createdAt, new Date(Date.now() - 7 * 86_400_000))))
      .orderBy(desc(stories.createdAt));
    const policy = await featurePolicy(db, "stories", access.business.country);
    const now = new Date();
    return { data: (await hydrate(rows)).map((s, i) => ({ ...s, status: rows[i]!.status, live: rows[i]!.status === "active" && rows[i]!.expiresAt > now })), available: policy.allowed };
  });
};

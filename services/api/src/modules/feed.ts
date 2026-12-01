import { businessFollows, businesses, categories, competitionEntries, competitions, feedFeedback, products, userProfiles, videoLikes, videoProducts, videoSaves, videos } from "@vybe/db";
import { AD_LIMITS, COUNTRY_CODES, diversify, FEED_TABS, feedReasons, getCountry, rankScore, searchSchema, trendingScore, AD_CTA_LABEL, type AdCta } from "@vybe/domain";
import { isEnabled } from "../lib/flags";
import { adDestination, serveAd } from "./ads";
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { unauthenticated } from "../lib/errors";
import type { ModulePlugin } from "./types";
import { loadProducts, publicProduct } from "./catalog/service";
import { decodeCursor, encodeCursor, hydrate, publicEligibility, videoSelect } from "./videos/query";

const feedQuery = z.object({
  tab: z.enum(FEED_TABS).default("for_you"),
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
  /** Anonymous visitors may pick a country for the Local tab. */
  country: z.enum(COUNTRY_CODES).optional(),
});

const POOL_SIZE = 400;
const DAY = 86_400_000;

/** Escape LIKE wildcards in user input. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export const feedRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/feed", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } }, schema: { tags: ["feed"], querystring: feedQuery } }, async (req) => {
    const viewer = req.user;
    const country = viewer?.country ?? req.query.country ?? null;
    const { tab, limit } = req.query;
    const eligible = publicEligibility(viewer, country);

    // Chronological tabs use keyset pagination.
    if (tab === "following" || tab === "local") {
      if (tab === "following" && !viewer) throw unauthenticated();
      const c = decodeCursor<{ t: string; id: string }>(req.query.cursor);
      const scope =
        tab === "following"
          ? inArray(videos.businessId, db.select({ id: businessFollows.businessId }).from(businessFollows).where(eq(businessFollows.userId, viewer!.id)))
          : country ? eq(videos.country, country) : sql`false`;
      const rows = await videoSelect(db)
        .where(and(eligible, scope, c ? or(lt(videos.publishedAt, new Date(c.t)), and(eq(videos.publishedAt, new Date(c.t)), lt(videos.id, c.id))) : undefined))
        .orderBy(desc(videos.publishedAt), desc(videos.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        tab,
        data: await hydrate(db, viewer, page),
        nextCursor: rows.length > limit && last ? encodeCursor({ t: last.v.publishedAt!.toISOString(), id: last.v.id }) : null,
      };
    }

    // Ranked tabs: score a recent candidate pool, then paginate the ranked list by offset.
    const windowDays = tab === "trending" ? 14 : 60;
    // Deals: videos tagging at least one live, approved product that is on sale.
    const dealsOnly = tab === "deals"
      ? sql`exists (select 1 from ${videoProducts} vp join ${products} p on p.id = vp.product_id
          where vp.video_id = ${videos.id} and p.status = 'active' and p.policy_status = 'approved' and p.on_sale)`
      : tab === "competitions"
        ? sql`exists (select 1 from ${competitionEntries} ce join ${competitions} c on c.id = ce.competition_id
            where ce.video_id = ${videos.id} and ce.status = 'accepted' and c.status in ('active', 'submission_closed', 'judging'))`
        : undefined;
    // X3 feed controls: the viewer's own "hide" and "show less" choices.
    const controls = viewer && tab !== "trending" && (await isEnabled(db, "feed_controls", viewer))
      ? await db.select().from(feedFeedback).where(eq(feedFeedback.userId, viewer.id)) : [];
    const hidden = controls.filter((c) => c.kind === "hide_video").map((c) => c.targetId);
    const lessBusiness = new Set(controls.filter((c) => c.kind === "less_business").map((c) => c.targetId));
    const lessCategory = new Set(controls.filter((c) => c.kind === "less_category").map((c) => c.targetId));
    const pool = await videoSelect(db)
      .where(and(eligible, dealsOnly, gte(videos.publishedAt, new Date(Date.now() - windowDays * DAY)), hidden.length ? sql`${videos.id}::text not in (${sql.join(hidden.map((h) => sql`${h}`), sql`, `)})` : undefined))
      .orderBy(desc(videos.publishedAt))
      .limit(POOL_SIZE);

    let interests = new Set<string>();
    let followed = new Set<string>();
    if (viewer && (tab === "for_you" || tab === "deals" || tab === "competitions")) {
      const [p] = await db.select({ interests: userProfiles.interests }).from(userProfiles).where(eq(userProfiles.userId, viewer.id));
      interests = new Set(p?.interests ?? []);
      followed = new Set((await db.select({ id: businessFollows.businessId }).from(businessFollows).where(eq(businessFollows.userId, viewer.id))).map((f) => f.id));
    }
    // Categories of videos the viewer liked or saved in the last 30 days (their own actions, not inferred traits).
    let engaged = new Set<string>();
    if (viewer && tab === "for_you") {
      const since = new Date(Date.now() - 30 * DAY);
      const rows = await db.selectDistinct({ slug: categories.slug }).from(videos)
        .innerJoin(businesses, eq(businesses.id, videos.businessId)).innerJoin(categories, eq(categories.id, businesses.categoryId))
        .where(sql`${videos.id} in (select video_id from ${videoLikes} where user_id = ${viewer.id} and created_at >= ${since} union select video_id from ${videoSaves} where user_id = ${viewer.id} and created_at >= ${since})`);
      engaged = new Set(rows.map((r) => r.slug));
    }
    const now = new Date();
    const scored = pool.map((r) => {
      const input = {
        publishedAt: r.v.publishedAt!, views: r.v.viewCount, likes: r.v.likeCount, comments: r.v.commentCount, saves: r.v.saveCount, shares: r.v.shareCount,
        followed: !!r.business?.id && followed.has(r.business.id),
        interestMatch: !!r.categorySlug && interests.has(r.categorySlug),
        local: !!country && r.v.country === country,
        engagedMatch: !!r.categorySlug && engaged.has(r.categorySlug),
        demoted: (!!r.business?.id && lessBusiness.has(r.business.id)) || (!!r.categorySlug && lessCategory.has(r.categorySlug)),
      };
      return { r, input, s: tab === "trending" ? trendingScore(input, now) : rankScore(input, now) };
    });
    scored.sort((a, b) => b.s - a.s || b.r.v.id.localeCompare(a.r.v.id));
    if (tab === "for_you") {
      // Exposure diversity: no more than two videos from the same source in any run of eight.
      const spread = diversify(scored, (x) => x.r.business?.id ?? x.r.creator.handle, 2, 8);
      scored.splice(0, scored.length, ...spread);
    }
    const trendingCut = [...scored].map((x) => trendingScore(x.input, now)).sort((a, b) => b - a)[Math.floor(scored.length * 0.1)] ?? Infinity;
    const catNames = new Map((await db.select({ slug: categories.slug, name: categories.name }).from(categories)).map((c) => [c.slug, c.name]));
    const offset = decodeCursor<{ o: number }>(req.query.cursor)?.o ?? 0;
    const pageScored = scored.slice(offset, offset + limit);
    const page = pageScored.map((x) => x.r);
    const data: (Awaited<ReturnType<typeof hydrate>>[number] & { sponsored?: { campaignId: string; label: string; cta: string; destination: string }; reasons?: string[] })[] = await hydrate(db, viewer, page);
    if (tab === "for_you") {
      data.forEach((d, i) => {
        const x = pageScored[i]!;
        d.reasons = feedReasons({
          followed: !!x.input.followed, interestMatch: !!x.input.interestMatch, engagedMatch: !!x.input.engagedMatch, local: !!x.input.local,
          trending: trendingScore(x.input, now) >= trendingCut, businessName: x.r.business?.name, categoryName: x.r.categorySlug ? catNames.get(x.r.categorySlug) : null,
          country: getCountry(x.r.v.country)?.name ?? x.r.v.country,
        });
      });
    }
    // Ads v1: at most one clearly labelled sponsored video per page of the For You feed.
    if (tab === "for_you" && data.length >= AD_LIMITS.insertEvery - 1) {
      const ad = await serveAd(db, viewer, data.map((d) => d.id));
      if (ad) {
        const [row] = await videoSelect(db).where(and(eligible, eq(videos.id, ad.videoId))).limit(1);
        if (row) {
          const [dto] = await hydrate(db, viewer, [row]);
          data.splice(AD_LIMITS.insertEvery - 1, 0, { ...dto!, sponsored: { campaignId: ad.id, label: "Sponsored", cta: AD_CTA_LABEL[ad.cta as AdCta] ?? "Learn more", destination: adDestination(ad, dto!.business?.slug ?? "") } });
        }
      }
    }
    return {
      tab,
      data,
      nextCursor: offset + limit < scored.length ? encodeCursor({ o: offset + limit }) : null,
    };
  });

  // ── Search v1: Postgres text matching (adapter to a search engine arrives with scale) ──
  app.get("/search", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["search"], querystring: searchSchema } }, async (req) => {
    const viewer = req.user;
    const { q, type, category, country, verified, limit } = req.query;
    const term = q.replace(/^#/, "").trim();
    const want = (t: string) => type === "all" || type === t;
    const eligible = publicEligibility(viewer, viewer?.country ?? null);

    const [videoRows, bizRows, tagRows, productRows] = await Promise.all([
      want("videos") && term
        ? videoSelect(db)
            .where(and(eligible, or(
              ilike(videos.caption, like(term)),
              sql`exists (select 1 from unnest(${videos.hashtags}) h where h like ${like(term.toLowerCase())})`,
              ilike(businesses.name, like(term)),
              ilike(userProfiles.handle, like(term)),
            ), category ? eq(categories.slug, category) : undefined))
            .orderBy(desc(videos.likeCount), desc(videos.publishedAt))
            .limit(limit)
        : Promise.resolve([]),
      want("businesses")
        ? db.select({ b: businesses, category: categories, followers: sql<number>`(select count(*)::int from ${businessFollows} bf where bf.business_id = ${businesses.id})` })
            .from(businesses).leftJoin(categories, eq(categories.id, businesses.categoryId))
            .where(and(
              eq(businesses.status, "active"),
              term ? or(ilike(businesses.name, like(term)), ilike(businesses.tagline, like(term)), ilike(businesses.description, like(term))) : undefined,
              category ? eq(categories.slug, category) : undefined,
              country ? eq(businesses.country, country) : undefined,
              verified ? eq(businesses.verificationStatus, "verified") : undefined,
            ))
            .orderBy(desc(sql`(select count(*) from ${businessFollows} bf where bf.business_id = ${businesses.id})`), businesses.name)
            .limit(limit)
        : Promise.resolve([]),
      want("hashtags") && term ? hashtagCounts(term.toLowerCase(), 14 * 365, limit) : Promise.resolve([]),
      want("products") && term
        ? db.select({ id: products.id }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).leftJoin(categories, eq(categories.id, products.categoryId))
            .where(and(eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active"),
              or(ilike(products.title, like(term)), ilike(products.description, like(term)), ilike(businesses.name, like(term))),
              category ? eq(categories.slug, category) : undefined))
            .orderBy(desc(products.onSale), desc(products.updatedAt)).limit(limit)
        : Promise.resolve([]),
    ]);

    return {
      query: q,
      videos: await hydrate(db, viewer, videoRows),
      businesses: bizRows.map(({ b, category: c, followers }) => ({
        id: b.id, name: b.name, slug: b.slug, tagline: b.tagline, logoUrl: b.logoUrl, country: b.country,
        verificationStatus: b.verificationStatus, category: c ? { slug: c.slug, name: c.name } : null, followers,
      })),
      hashtags: tagRows,
      products: (await loadProducts(db, productRows.map((p) => p.id), viewer?.country ?? null)).map(publicProduct),
    };
  });

  app.get("/trends/hashtags", { schema: { tags: ["search"] } }, async (_req, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return { data: await hashtagCounts(null, 14, 12) };
  });

  /** Hashtag popularity among eligible public videos (global scope). */
  async function hashtagCounts(prefix: string | null, days: number, limit: number) {
    const rows = await db.execute<{ tag: string; videos: number; likes: number }>(sql`
      select h as tag, count(*)::int as videos, coalesce(sum(v.like_count), 0)::int as likes
      from ${videos} v
      left join ${businesses} b on b.id = v.business_id
      cross join lateral unnest(v.hashtags) as h
      where v.status = 'published' and v.moderation_status = 'approved' and v.visibility = 'public'
        and v.allowed_countries is null and (v.business_id is null or b.status = 'active')
        and v.published_at >= ${new Date(Date.now() - days * DAY)}
        ${prefix ? sql`and h like ${`${prefix.replace(/[\\%_]/g, (m) => `\\${m}`)}%`}` : sql``}
      group by h
      order by count(*) desc, sum(v.like_count) desc, h
      limit ${limit}
    `);
    return (rows as unknown as { rows?: { tag: string; videos: number; likes: number }[] }).rows ?? (rows as unknown as { tag: string; videos: number; likes: number }[]);
  }
};

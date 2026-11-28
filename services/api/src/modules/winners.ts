import {
  businesses, categories, competitionAwards, competitionEntries, competitionPrizes, competitions, fulfillmentCases, mediaAssets, regions,
  videos, winnerPublications,
} from "@vybe/db";
import { getCountry, publicLabel, winnersQuerySchema, type EvidenceLevel, type FulfillmentStatus } from "@vybe/domain";
import { and, desc, eq, gte, ilike, inArray, isNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { invalid } from "../lib/errors";
import { mediaUrl } from "../lib/media-url";
import type { ModulePlugin } from "./types";

const DAY = 86_400_000;
const PERIOD_DAYS = { today: 1, week: 7, month: 30, current: 14 } as const;
const VERIFIED_EVIDENCE: string[] = ["provider_confirmed", "winner_confirmed", "platform_reviewed"];
const IN_PROGRESS = ["claim_pending", "claimed", "preparing", "shipped"] as const;

const querySchema = winnersQuerySchema.extend({ q: z.string().trim().max(60).optional() });

function encodeCursor(at: Date, id: string) { return Buffer.from(`${at.toISOString()}|${id}`).toString("base64url"); }
function decodeCursor(s: string) {
  const [at, id] = Buffer.from(s, "base64url").toString().split("|");
  const d = new Date(at ?? "");
  if (!id || Number.isNaN(d.getTime()) || !/^[0-9a-f-]{36}$/.test(id)) throw invalid("Bad cursor");
  return { at: d, id };
}

/**
 * Winners & Rewards Center. Privacy rule: a winner appears ONLY if they consented (winner_publications.consent),
 * and only at the location level they chose — "none" winners never appear in country/region views and show
 * no location worldwide. Expired/cancelled awards are never listed.
 */
export const winnerRoutes: ModulePlugin = async (app, { db }) => {
  function baseConditions(q: z.infer<typeof querySchema>, now: Date): SQL[] {
    const c: SQL[] = [
      eq(winnerPublications.consent, true),
      lte(winnerPublications.publicationStart, now),
      or(isNull(winnerPublications.publicationEnd), gte(winnerPublications.publicationEnd, now))!,
      notInArray(fulfillmentCases.status, ["expired", "cancelled"]),
      eq(businesses.status, "active"),
    ];
    if (q.scope === "country" || q.country) {
      if (!q.country) throw invalid("Choose a country", [{ path: "country", message: "Required" }]);
      c.push(eq(winnerPublications.countryCode, q.country), inArray(winnerPublications.locationLevel, ["country", "region"]));
    }
    if (q.scope === "region" || q.region) {
      if (!q.region) throw invalid("Choose a region", [{ path: "region", message: "Required" }]);
      c.push(eq(winnerPublications.regionId, q.region), eq(winnerPublications.locationLevel, "region"));
    }
    if (q.scope === "category" || q.category) {
      if (!q.category) throw invalid("Choose a category", [{ path: "category", message: "Required" }]);
      c.push(eq(categories.slug, q.category));
    }
    if (q.period !== "all") c.push(gte(winnerPublications.publicationStart, new Date(now.getTime() - PERIOD_DAYS[q.period] * DAY)));
    if (q.rank) c.push(eq(winnerPublications.rank, q.rank));
    if (q.status === "verified") c.push(inArray(fulfillmentCases.status, ["delivered", "closed"]), inArray(fulfillmentCases.evidenceLevel, VERIFIED_EVIDENCE));
    if (q.status === "in_progress") c.push(inArray(fulfillmentCases.status, IN_PROGRESS));
    if (q.q) {
      const like = `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      c.push(or(ilike(winnerPublications.displayNameSnapshot, like), ilike(competitions.title, like), ilike(businesses.name, like))!);
    }
    return c;
  }

  const selectBase = () => db.select({ p: winnerPublications, c: fulfillmentCases, comp: competitions, b: businesses, cat: categories, region: regions })
    .from(winnerPublications)
    .innerJoin(fulfillmentCases, eq(fulfillmentCases.id, winnerPublications.caseId))
    .innerJoin(competitions, eq(competitions.id, winnerPublications.competitionId))
    .innerJoin(businesses, eq(businesses.id, competitions.businessId))
    .leftJoin(categories, eq(categories.id, businesses.categoryId))
    .leftJoin(regions, eq(regions.id, winnerPublications.regionId));

  app.get("/winners", { schema: { tags: ["winners"], querystring: querySchema } }, async (req) => {
    const q = req.query;
    const now = new Date();
    const conds = baseConditions(q, now);
    if (q.cursor) {
      const cur = decodeCursor(q.cursor);
      conds.push(sql`(${winnerPublications.publicationStart}, ${winnerPublications.id}) < (${cur.at}, ${cur.id})`);
    }
    const rows = await selectBase().where(and(...conds)).orderBy(desc(winnerPublications.publicationStart), desc(winnerPublications.id)).limit(q.limit + 1);
    const page = rows.slice(0, q.limit);

    // Prize titles + the winning entry's poster (only with media permission and a still-public video).
    const prizeIds = page.map((r) => r.c.prizeId).filter((x): x is string => !!x);
    const prizes = prizeIds.length ? await db.select().from(competitionPrizes).where(inArray(competitionPrizes.id, prizeIds)) : [];
    const mediaAwardIds = page.filter((r) => r.p.mediaPermission).map((r) => r.p.awardId);
    const posters = mediaAwardIds.length ? await db.select({ awardId: competitionAwards.id, videoId: videos.id, poster: mediaAssets.posterAssetId })
      .from(competitionAwards).innerJoin(competitionEntries, eq(competitionEntries.id, competitionAwards.entryId))
      .innerJoin(videos, eq(videos.id, competitionEntries.videoId)).innerJoin(mediaAssets, eq(mediaAssets.id, videos.mediaAssetId))
      .where(and(inArray(competitionAwards.id, mediaAwardIds), eq(videos.status, "published"), eq(videos.visibility, "public"), eq(videos.moderationStatus, "approved"))) : [];

    return {
      data: page.map(({ p, c, comp, b, cat, region }) => {
        const prize = prizes.find((x) => x.id === c.prizeId);
        const poster = posters.find((x) => x.awardId === p.awardId);
        return {
          id: p.id, displayName: p.displayNameSnapshot, rank: p.rank, publishedAt: p.publicationStart,
          location: p.locationLevel === "none" ? null : { countryCode: p.countryCode, country: getCountry(p.countryCode)?.name ?? p.countryCode, region: p.locationLevel === "region" ? region?.name ?? null : null },
          prize: prize ? { title: prize.title, awardName: prize.awardName, valueMinor: prize.valueMinor, currency: comp.currency, kind: prize.kind } : null,
          status: publicLabel(c.status as FulfillmentStatus, c.evidenceLevel as EvidenceLevel | null, c.method),
          competition: { id: comp.id, title: comp.title },
          business: { name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: b.verificationStatus === "verified" },
          category: cat ? { slug: cat.slug, name: cat.name } : null,
          video: poster ? { id: poster.videoId, posterUrl: poster.poster ? mediaUrl(poster.poster) : null } : null,
        };
      }),
      nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!.p.publicationStart, page[page.length - 1]!.p.id) : null,
    };
  });

  app.get("/winners/stats", { schema: { tags: ["winners"], querystring: querySchema.omit({ cursor: true, limit: true }) } }, async (req) => {
    const now = new Date();
    const rows = await db.select({ at: winnerPublications.publicationStart, country: winnerPublications.countryCode, level: winnerPublications.locationLevel, status: fulfillmentCases.status, evidence: fulfillmentCases.evidenceLevel, cat: categories.slug, catName: categories.name })
      .from(winnerPublications)
      .innerJoin(fulfillmentCases, eq(fulfillmentCases.id, winnerPublications.caseId))
      .innerJoin(competitions, eq(competitions.id, winnerPublications.competitionId))
      .innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .leftJoin(categories, eq(categories.id, businesses.categoryId))
      .leftJoin(regions, eq(regions.id, winnerPublications.regionId))
      .where(and(...baseConditions({ ...req.query, limit: 1 }, now))).limit(5000);
    const verified = rows.filter((r) => ["delivered", "closed"].includes(r.status) && VERIFIED_EVIDENCE.includes(r.evidence ?? "")).length;
    const byCountry = new Map<string, number>();
    for (const r of rows) if (r.level !== "none") byCountry.set(r.country, (byCountry.get(r.country) ?? 0) + 1);
    const byCategory = new Map<string, { name: string; n: number }>();
    for (const r of rows) if (r.cat) byCategory.set(r.cat, { name: r.catName!, n: (byCategory.get(r.cat)?.n ?? 0) + 1 });
    // Weekly trend for the last 8 weeks (oldest first).
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const end = now.getTime() - (7 - i) * 7 * DAY;
      return { weekEnding: new Date(end).toISOString().slice(0, 10), winners: rows.filter((r) => r.at.getTime() <= end && r.at.getTime() > end - 7 * DAY).length };
    });
    return {
      winners: rows.length, verifiedDeliveries: verified, inProgress: rows.filter((r) => (IN_PROGRESS as readonly string[]).includes(r.status)).length,
      countries: [...byCountry.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([code, n]) => ({ code, name: getCountry(code)?.name ?? code, winners: n })),
      categories: [...byCategory.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([slug, v]) => ({ slug, name: v.name, winners: v.n })),
      trend: weeks,
    };
  });
};

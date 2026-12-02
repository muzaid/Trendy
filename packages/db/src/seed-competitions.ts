/**
 * Demo competitions covering every lifecycle state:
 *  - Spice Challenge (Saffron & Salt): ACTIVE, jury rubric, verified assurance, guaranteed reward, entries pending/accepted
 *  - Trail Story Challenge (Northwind): FINALIZED, engagement judging, results + awards (one winner opted out of being named)
 *  - Cosy Village Speed-Build (Pixel Forge): SCHEDULED
 *  - Handloom Story Awards (Karachi Threads): REVIEW PENDING with evidence (shows the admin queue)
 *  - Glow Routine Review (Lumen): DRAFT, incomplete (shows the builder's launch checklist)
 */
import {
  allocateParticipantRewards, competitionDraftSchema, liability, officialRules, prizeRiskTier, rankEntries, toMinor, type CompetitionDraftInput,
} from "@vybe/domain";
import { eq } from "drizzle-orm";
import type { Db } from "./client";
import {
  assuranceEvidence, businesses, competitionAwards, competitionEntries, competitionPrizes, competitionProducts, competitionResults,
  competitionRuleVersions, competitions, competitionVotes, mediaAssets, participantRewards, videos,
} from "./schema";

const H = 3_600_000;

export interface SeedComp {
  business: string;
  status: "draft" | "review_pending" | "scheduled" | "active" | "finalized";
  startOffsetH: number; // relative to now (negative = past)
  durationH: number;
  draft: Omit<CompetitionDraftInput, "startAt" | "endAt" | "resultsBy">;
  assurance: "verified" | "evidence_submitted" | "none";
  products?: string[];
  entries?: { clip: string; user: string; status: "submitted" | "accepted" | "rejected"; consent: boolean; reason?: string; product?: string; votes?: string[] }[];
}

const COMPS: SeedComp[] = [
  {
    business: "saffron-and-salt", status: "active", startOffsetH: -120, durationH: 192, assurance: "verified", products: ["zaatar-blend"],
    draft: {
      title: "The Spice Challenge", tagline: "Show us your best za'atar creation — every finisher gets dessert on us",
      description: "Cook something with za'atar, film it in under a minute and post it with #spicechallenge. Chef Layla and the kitchen team will judge every accepted entry on flavour story, creativity and how well you show your technique. The top three win a chef's table, a cooking class and a spice hamper — and every eligible finisher gets a dessert voucher.",
      format: "video_challenge", currency: "AED", judgingMethod: "jury_rubric",
      rubric: [{ key: "creativity", label: "Creativity", weight: 40 }, { key: "technique", label: "Technique on camera", weight: 35 }, { key: "story", label: "Flavour story", weight: 25 }],
      eligibility: { minAge: 18, maxAge: null, countries: ["AE", "PK", "IN", "GB"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 2, requiredHashtag: "spicechallenge", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 90, instructions: "Cook any dish that uses za'atar, film the key moment, and post it with #spicechallenge in the caption.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "Chef's table for four", description: "A seven-course tasting menu at the chef's table, with drinks pairing.", prizeType: "experience", value: "1200.00", fulfillmentMethod: "in_person", deliveryDays: 60, claimWindowDays: 14, taxResponsibility: "business", restrictions: "Valid Sunday–Thursday for 6 months. Travel to Dubai not included." },
        { kind: "rank", rank: 2, title: "Private cooking class", description: "A two-hour private class with Chef Layla for up to two people.", prizeType: "experience", value: "450.00", fulfillmentMethod: "in_person", deliveryDays: 60, claimWindowDays: 14, taxResponsibility: "business", restrictions: "Travel to Dubai not included." },
        { kind: "rank", rank: 3, title: "Signature spice hamper", description: "Our za'atar, sumac, Aleppo pepper and a recipe booklet.", prizeType: "physical", value: "180.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["AE", "PK", "IN", "GB"], taxResponsibility: "business" },
      ],
      participantReward: { title: "Dessert voucher", description: "One kunafa or ice-cream sandwich at Saffron & Salt.", rewardType: "voucher", completionCriteria: "Your entry is accepted (it follows the brief and includes #spicechallenge).", unitValue: "25.00", cap: 2000, inventoryCommitted: 2000, fulfillmentMethod: "email_voucher", deliveryDays: 7, redeemWithinDays: 90, terms: "Dine-in only. Can be redeemed by someone else on your behalf." },
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-noor-spice", user: "noor", status: "accepted", consent: true },
      { clip: "entry-ayesha-spice", user: "ayesha", status: "accepted", consent: true },
      { clip: "entry-arjun-spice", user: "arjun", status: "accepted", consent: false },
      { clip: "entry-chloe-spice", user: "chloe", status: "submitted", consent: true },
    ],
  },
  {
    business: "northwind-outdoor", status: "finalized", startOffsetH: -480, durationH: 312, assurance: "verified", products: ["trail-shell"],
    draft: {
      title: "Trail Story Challenge", tagline: "Your best trail moment, in under a minute",
      description: "Share the story of a trail day that tested you. The three most-liked accepted entries when entries close win Northwind gear, and every accepted entrant gets 15% off their next order.",
      format: "video_challenge", currency: "USD", judgingMethod: "engagement", engagementMetric: "likes", rubric: [],
      eligibility: { minAge: 18, maxAge: null, countries: ["US", "GB", "DE"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "trailstory", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 120, instructions: "Post a video about a memorable trail day with #trailstory.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "Trail Shell 3L Jacket", description: "Our flagship waterproof shell in your size.", prizeType: "physical", value: "249.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE"], taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Ultralight One-Night Camp Kit", description: "Stove, pot, headlamp and dry bags.", prizeType: "physical", value: "189.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE"], taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "Merino Trail Socks (3 pairs)", description: "Three pairs in your size.", prizeType: "physical", value: "72.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE"], taxResponsibility: "business" },
      ],
      participantReward: { title: "15% off your next order", description: "Single-use code for northwindoutdoor.example.", rewardType: "voucher", completionCriteria: "Your entry is accepted.", unitValue: "10.00", cap: 500, inventoryCommitted: 500, fulfillmentMethod: "digital_code", deliveryDays: 3, redeemWithinDays: 60, terms: "Excludes sale items." },
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-ben-trail", user: "ben", status: "accepted", consent: true },
      { clip: "entry-maya-trail", user: "maya", status: "accepted", consent: false },
      { clip: "entry-chloe-trail", user: "chloe", status: "accepted", consent: true },
      { clip: "entry-felix-trail", user: "felix", status: "accepted", consent: true },
    ],
  },
  {
    business: "pixel-forge", status: "scheduled", startOffsetH: 48, durationH: 168, assurance: "verified", products: ["harbour-game"],
    draft: {
      title: "Cosy Village Speed-Build", tagline: "15 minutes. One cosy village. Show us yours.",
      description: "Build a cosy village in Harbour Village in 15 minutes or less and post the timelapse with #cosybuild. The studio team judges on charm, creativity and clever use of space.",
      format: "skill_contest", currency: "EUR", judgingMethod: "jury_rubric",
      rubric: [{ key: "charm", label: "Charm", weight: 40 }, { key: "creativity", label: "Creativity", weight: 40 }, { key: "layout", label: "Use of space", weight: 20 }],
      eligibility: { minAge: 18, maxAge: null, countries: ["DE", "GB", "US", "IN", "BR"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "cosybuild", requireProductTag: false, newVideosOnly: true, minDurationSec: 10, maxDurationSec: 180, instructions: "Record a timelapse of a village you built in 15 minutes and post it with #cosybuild.", autoAccept: true },
      prizes: [
        { kind: "rank", rank: 1, title: "Signed artbook + 5 game keys", description: "Hardcover artbook signed by the team, plus five keys to share.", prizeType: "physical", value: "90.00", fulfillmentMethod: "shipping", deliveryDays: 21, claimWindowDays: 14, shipsTo: ["DE", "GB", "US", "IN", "BR"], taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "3 game keys", description: "Three Harbour Village keys.", prizeType: "digital", value: "59.97", fulfillmentMethod: "digital_code", deliveryDays: 3, claimWindowDays: 14, taxResponsibility: "not_applicable" },
        { kind: "rank", rank: 3, title: "Game key", description: "One Harbour Village key.", prizeType: "digital", value: "19.99", fulfillmentMethod: "digital_code", deliveryDays: 3, claimWindowDays: 14, taxResponsibility: "not_applicable" },
      ],
      participantReward: { title: "Exclusive wallpaper pack", description: "Four 4K wallpapers from the artbook.", rewardType: "digital", completionCriteria: "Your timelapse is posted with #cosybuild and accepted.", unitValue: "0.50", cap: 1000, inventoryCommitted: 1000, fulfillmentMethod: "digital_code", deliveryDays: 2, redeemWithinDays: 365, terms: "" },
      linkedProductIds: [],
    },
  },
  {
    business: "karachi-threads", status: "review_pending", startOffsetH: 72, durationH: 336, assurance: "evidence_submitted", products: ["kurta"],
    draft: {
      title: "Handloom Story Awards", tagline: "Tell the story behind a handwoven piece you love",
      description: "Show us a handloom piece from your family or wardrobe and tell its story. Our weavers will pick the stories that move them most. First place wins a handwoven wedding ensemble made to measure.",
      format: "review_ugc", currency: "PKR", judgingMethod: "jury_rubric",
      rubric: [{ key: "story", label: "Story", weight: 60 }, { key: "craft", label: "Appreciation of craft", weight: 40 }],
      eligibility: { minAge: 18, maxAge: null, countries: ["PK", "AE", "GB"], minAccountAgeDays: 7, mustFollowBusiness: true, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "handloomstory", requireProductTag: false, newVideosOnly: true, minDurationSec: 10, maxDurationSec: 180, instructions: "Film a handloom piece you love and tell us its story. Use #handloomstory.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "Made-to-measure wedding ensemble", description: "Handwoven khaddar and silk ensemble, tailored to you.", prizeType: "physical", value: "150000.00", fulfillmentMethod: "shipping", deliveryDays: 60, claimWindowDays: 21, shipsTo: ["PK", "AE", "GB"], taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Block-printed ajrak shawl", description: "Natural-dye ajrak.", prizeType: "physical", value: "7500.00", fulfillmentMethod: "shipping", deliveryDays: 14, claimWindowDays: 14, shipsTo: ["PK", "AE", "GB"], taxResponsibility: "business" },
      ],
      participantReward: null,
      linkedProductIds: [],
    },
  },
  {
    business: "lumen-skin-lab", status: "draft", startOffsetH: 240, durationH: 240, assurance: "none",
    draft: {
      title: "Glow Routine Review", tagline: "", description: "Share your honest routine.",
      format: "review_ugc", currency: "GBP", judgingMethod: "jury_rubric", rubric: [{ key: "honesty", label: "Honesty", weight: 100 }],
      eligibility: { minAge: 16, maxAge: null, countries: ["GB", "DE"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: null, requireProductTag: true, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 120, instructions: "Show your real morning routine.", autoAccept: false },
      prizes: [{ kind: "rank", rank: 1, title: "A year of Lumen serums", description: "", prizeType: "physical", value: "288.00", fulfillmentMethod: "shipping", deliveryDays: 14, claimWindowDays: 14, taxResponsibility: "business" }],
      participantReward: { title: "Sample kit", description: "", rewardType: "physical", completionCriteria: "Your review is accepted.", unitValue: "6.00", cap: 300, inventoryCommitted: 120, fulfillmentMethod: "shipping", deliveryDays: 10, redeemWithinDays: 60, terms: "" },
      linkedProductIds: [],
    },
  },
];

export interface SeedCompRefs { userIds: Map<string, string>; videoIdByClip: Map<string, string>; productIdByKey: Map<string, string> }

export async function seedCompetitions(db: Db, refs: SeedCompRefs, log: (m: string) => void) {
  const count = await seedCompetitionList(db, COMPS, refs);
  log(`Seeded ${count} competitions (active, finalized, scheduled, in review, draft) with entries, evidence and results.`);
}

/** Creates each competition with its prizes, rewards, evidence, rules, entries, public votes and (when finalized) results. */
export async function seedCompetitionList(db: Db, comps: SeedComp[], refs: SeedCompRefs): Promise<number> {
  const now = Date.now();
  const bizRows = await db.select().from(businesses);
  let count = 0;
  for (const sc of comps) {
    const biz = bizRows.find((b) => b.slug === sc.business);
    if (!biz) continue;
    const startAt = new Date(now + sc.startOffsetH * H);
    const endAt = new Date(startAt.getTime() + sc.durationH * H);
    const resultsBy = new Date(endAt.getTime() + 7 * 24 * H);
    const draft = competitionDraftSchema.parse({
      ...sc.draft, startAt: startAt.toISOString(), endAt: endAt.toISOString(), resultsBy: resultsBy.toISOString(),
      linkedProductIds: (sc.products ?? []).map((k) => refs.productIdByKey.get(k)).filter(Boolean),
    });
    const minor = (v: string) => toMinor(v, draft.currency)!;
    const lia = liability(
      draft.prizes.map((p) => ({ title: p.title, rank: p.rank, awardName: p.awardName, prizeType: p.prizeType, valueMinor: minor(p.value), quantity: p.quantity })),
      draft.participantReward ? { title: draft.participantReward.title, unitValueMinor: minor(draft.participantReward.unitValue), cap: draft.participantReward.cap, rewardType: draft.participantReward.rewardType } : null,
      draft.currency,
    );
    const published = sc.status !== "draft" && sc.status !== "review_pending";
    const owner = biz.ownerUserId;
    const [comp] = await db.insert(competitions).values({
      businessId: biz.id, title: draft.title, tagline: draft.tagline, description: draft.description, format: draft.format,
      status: sc.status === "finalized" ? "judging" : sc.status, startAt, endAt, resultsBy, currency: draft.currency,
      judgingMethod: draft.judgingMethod, engagementMetric: draft.engagementMetric, rubric: draft.rubric, judgingConfig: draft.judgingConfig as unknown as Record<string, unknown>, eligibility: draft.eligibility, entryRules: draft.entryRules,
      rulesVersion: sc.status === "draft" ? 0 : 1, liabilityMinor: lia.totalMinor, riskTier: lia.overallTier,
      submittedBy: sc.status === "draft" ? null : owner, submittedAt: sc.status === "draft" ? null : new Date(startAt.getTime() - 48 * H),
      publishedAt: published ? new Date(startAt.getTime() - 24 * H) : null,
      createdAt: new Date(startAt.getTime() - 72 * H),
    }).returning();
    const cid = comp!.id;

    const prizeRows = [];
    for (const [i, p] of draft.prizes.entries()) {
      const tier = prizeRiskTier(p.prizeType, minor(p.value) * p.quantity, draft.currency);
      const assurance = tier === "low" ? "none" : sc.assurance;
      const [row] = await db.insert(competitionPrizes).values({
        competitionId: cid, kind: p.kind, rank: p.rank, awardName: p.awardName, title: p.title, description: p.description, prizeType: p.prizeType,
        valueMinor: minor(p.value), quantity: p.quantity, fulfillmentMethod: p.fulfillmentMethod, deliveryDays: p.deliveryDays, claimWindowDays: p.claimWindowDays,
        shipsTo: p.shipsTo, taxResponsibility: p.taxResponsibility, restrictions: p.restrictions, riskTier: tier, assuranceStatus: assurance, position: i,
      }).returning();
      prizeRows.push(row!);
    }
    let rewardRow: typeof participantRewards.$inferSelect | null = null;
    if (draft.participantReward) {
      const r = draft.participantReward;
      const tier = prizeRiskTier(r.rewardType === "physical" ? "physical" : "voucher", minor(r.unitValue) * r.cap, draft.currency);
      [rewardRow] = await db.insert(participantRewards).values({
        competitionId: cid, title: r.title, description: r.description, rewardType: r.rewardType, completionCriteria: r.completionCriteria,
        unitValueMinor: minor(r.unitValue), cap: r.cap, inventoryCommitted: r.inventoryCommitted, fulfillmentMethod: r.fulfillmentMethod,
        deliveryDays: r.deliveryDays, redeemWithinDays: r.redeemWithinDays, terms: r.terms, riskTier: tier, assuranceStatus: tier === "low" ? "none" : sc.assurance,
      }).returning() as [typeof participantRewards.$inferSelect];
    }
    if (draft.linkedProductIds.length) await db.insert(competitionProducts).values(draft.linkedProductIds.map((productId) => ({ competitionId: cid, productId })));

    // Evidence (reuses the business's first product image as a stand-in "inventory photo" — demo only).
    if (sc.assurance !== "none") {
      const [img] = await db.select().from(mediaAssets).where(eq(mediaAssets.businessId, biz.id)).limit(20).then((rows) => rows.filter((r) => r.kind === "image"));
      if (img) {
        for (const p of prizeRows.filter((x) => x.riskTier !== "low")) {
          await db.insert(assuranceEvidence).values({ competitionId: cid, prizeId: p.id, mediaAssetId: img.id, evidenceType: "inventory_photo", note: "Demo evidence (placeholder image)", uploadedBy: owner });
        }
        if (rewardRow && rewardRow.riskTier !== "low") {
          await db.insert(assuranceEvidence).values({ competitionId: cid, rewardId: rewardRow.id, mediaAssetId: img.id, evidenceType: "funding_confirmation", note: "Demo evidence (placeholder image)", uploadedBy: owner });
        }
      }
    }

    if (sc.status !== "draft") {
      await db.insert(competitionRuleVersions).values({ competitionId: cid, version: 1, snapshot: draft as unknown as Record<string, unknown>, officialRules: officialRules(draft, biz.name), createdBy: owner, createdAt: new Date(startAt.getTime() - 48 * H) });
    }

    // Entries
    const entryRows = [];
    for (const e of sc.entries ?? []) {
      const userId = refs.userIds.get(e.user);
      const videoId = refs.videoIdByClip.get(e.clip);
      if (!userId || !videoId) continue;
      const [v] = await db.select().from(videos).where(eq(videos.id, videoId));
      const submittedAt = new Date(Math.max(v!.publishedAt!.getTime() + 10 * 60 * 1000, startAt.getTime() + H));
      const [row] = await db.insert(competitionEntries).values({
        competitionId: cid, userId, videoId, status: e.status, rulesVersion: 1, publicConsent: e.consent,
        eligibilitySnapshot: { checkedAt: submittedAt.toISOString(), source: "seed" }, submittedAt,
        reviewedBy: e.status === "submitted" ? null : owner, reviewedAt: e.status === "submitted" ? null : new Date(submittedAt.getTime() + 2 * H),
        metricSnapshot: sc.status === "finalized" ? { likes: v!.likeCount, views: v!.viewCount, at: endAt.toISOString() } : null,
      }).returning();
      entryRows.push(row!);
      // Public votes from real accounts, cast after the entry went in.
      for (const [i, voter] of (e.votes ?? []).entries()) {
        const voterUserId = refs.userIds.get(voter);
        if (voterUserId && voterUserId !== userId) {
          await db.insert(competitionVotes).values({ competitionId: cid, entryId: row!.id, voterUserId, createdAt: new Date(Math.min(now - H, submittedAt.getTime() + (i + 1) * 3 * H)) });
        }
      }
    }

    // Finalised results: rank by the frozen metric (domain ranking), award prizes and capped participant rewards.
    if (sc.status === "finalized") {
      const accepted = entryRows.filter((e) => e.status === "accepted");
      const ranked = rankEntries(accepted.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, score: e.metricSnapshot?.likes ?? 0 })));
      const finalizedAt = new Date(endAt.getTime() + 30 * H);
      for (const r of ranked) {
        const prize = prizeRows.find((p) => p.rank === r.rank);
        await db.insert(competitionResults).values({
          competitionId: cid, entryId: r.entryId, rank: r.rank, score: String(r.score), prizeId: prize?.id ?? null, rulesVersion: 1, method: "engagement",
          evidence: { tieBreak: "earliest_submission", metric: "likes" }, finalizedBy: owner, finalizedAt,
        });
        if (prize) await db.insert(competitionAwards).values({ competitionId: cid, kind: "prize", prizeId: prize.id, entryId: r.entryId, userId: r.userId, createdAt: finalizedAt });
      }
      if (rewardRow) {
        for (const a of allocateParticipantRewards(accepted.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt })), rewardRow.cap).awarded) {
          await db.insert(competitionAwards).values({ competitionId: cid, kind: "participant_reward", rewardId: rewardRow.id, entryId: a.entryId, userId: a.userId, createdAt: finalizedAt });
        }
      }
      await db.update(competitions).set({ status: "finalized", finalizedAt, finalizedBy: owner }).where(eq(competitions.id, cid));
    }
    count++;
  }
  return count;
}

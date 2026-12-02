import {
  assuranceEvidence, businessFollows, businessMembers, businesses, competitionAwards, competitionEntries, competitionPrizes, competitionProducts,
  competitionResults, competitionRuleVersions, competitionScores, competitions, countryPolicies, mediaAssets, participantRewards, products,
  userProfiles, users, videos, type Competition, type Db, competitionDisqualifications, competitionJudges, competitionVotes,
} from "@vybe/db";
import {
  allocateParticipantRewards, clockStatus, competitionDraftSchema, evaluateEligibility, fromMinor, launchCheck, liability, officialRules,
  prizeRiskTier, rankEntries, rubricScore, seededOrder, RUBRIC_METHODS, VOTE_METHODS, hybridScore, objectiveScore, voteIntegrity, judgingConfigSchema, toMinor, type CompetitionDraft, type CompetitionStatus, type CountryPolicy, type JudgingMethod,
  type EligibilityRules, type EntryRules,
} from "@vybe/domain";
import { and, asc, eq, inArray, ne, sql, isNotNull, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { conflict, invalid } from "../../lib/errors";
import { issueAllCases } from "../fulfillment/service";
import { mediaUrl } from "../../lib/media-url";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

// ── Loading ──

export async function loadFull(db: Tx, id: string) {
  const [c] = await db.select().from(competitions).where(eq(competitions.id, id)).limit(1);
  if (!c) return null;
  const [prizes, rewardRows, productRows, evidence] = await Promise.all([
    db.select().from(competitionPrizes).where(eq(competitionPrizes.competitionId, id)).orderBy(asc(competitionPrizes.position)),
    db.select().from(participantRewards).where(eq(participantRewards.competitionId, id)),
    db.select({ productId: competitionProducts.productId }).from(competitionProducts).where(eq(competitionProducts.competitionId, id)),
    db.select().from(assuranceEvidence).where(eq(assuranceEvidence.competitionId, id)).orderBy(asc(assuranceEvidence.createdAt)),
  ]);
  return { c, prizes, reward: rewardRows[0] ?? null, productIds: productRows.map((p) => p.productId), evidence };
}
export type FullCompetition = NonNullable<Awaited<ReturnType<typeof loadFull>>>;

/** DB rows → the domain draft shape (used for editing, launch checks and rules snapshots). */
export function toDraft(f: FullCompetition): CompetitionDraft {
  const { c } = f;
  return competitionDraftSchema.parse({
    title: c.title, tagline: c.tagline, description: c.description, format: c.format, coverAssetId: c.coverAssetId,
    startAt: c.startAt?.toISOString() ?? null, endAt: c.endAt?.toISOString() ?? null, resultsBy: c.resultsBy?.toISOString() ?? null,
    currency: c.currency, judgingMethod: c.judgingMethod, engagementMetric: c.engagementMetric, rubric: c.rubric,
    judgingConfig: c.judgingConfig, eligibility: c.eligibility, entryRules: c.entryRules,
    prizes: f.prizes.map((p) => ({
      id: p.id, kind: p.kind, rank: p.rank, awardName: p.awardName, title: p.title, description: p.description, prizeType: p.prizeType,
      value: fromMinor(p.valueMinor, c.currency), quantity: p.quantity, fulfillmentMethod: p.fulfillmentMethod, deliveryDays: p.deliveryDays,
      claimWindowDays: p.claimWindowDays, shipsTo: p.shipsTo, taxResponsibility: p.taxResponsibility, restrictions: p.restrictions,
    })),
    participantReward: f.reward ? {
      title: f.reward.title, description: f.reward.description, rewardType: f.reward.rewardType, completionCriteria: f.reward.completionCriteria,
      unitValue: fromMinor(f.reward.unitValueMinor, c.currency), cap: f.reward.cap, inventoryCommitted: f.reward.inventoryCommitted,
      fulfillmentMethod: f.reward.fulfillmentMethod, deliveryDays: f.reward.deliveryDays, redeemWithinDays: f.reward.redeemWithinDays, terms: f.reward.terms,
    } : null,
    linkedProductIds: f.productIds,
  });
}

// ── Policy ──

export async function policiesFor(db: Tx, countries: string[]): Promise<CountryPolicy[]> {
  if (!countries.length) return [];
  const rows = await db.select().from(countryPolicies).where(inArray(countryPolicies.countryCode, countries)).orderBy(asc(countryPolicies.policyVersion));
  return countries.map((country) => {
    const latest = (key: string) => rows.filter((r) => r.countryCode === country && r.featureKey === key && r.effectiveAt <= new Date()).at(-1);
    const comp = latest("competitions");
    return {
      country,
      competitionsEnabled: !!comp?.enabled,
      minAge: comp?.ageRule?.min ?? 18,
      randomDrawAllowed: !!latest("competitions.random_draw")?.enabled,
      purchaseRequiredAllowed: !!latest("competitions.purchase_required")?.enabled,
    };
  });
}

export async function runLaunchCheck(db: Tx, f: FullCompetition, now = new Date()) {
  const draft = toDraft(f);
  const live = f.productIds.length
    ? await db.select({ id: products.id }).from(products).where(and(inArray(products.id, f.productIds), eq(products.businessId, f.c.businessId), eq(products.status, "active"), eq(products.policyStatus, "approved")))
    : [];
  return launchCheck({
    draft, now,
    policies: await policiesFor(db, draft.eligibility.countries),
    assurance: { prizes: f.prizes.map((p) => p.assuranceStatus), reward: f.reward?.assuranceStatus ?? "none" },
    validProductIds: live.map((p) => p.id),
  });
}

// ── Saving drafts ──

/** Replace the editable configuration of a draft. Prize ids are preserved so evidence stays attached. */
export async function saveDraft(tx: Tx, f: FullCompetition, d: CompetitionDraft) {
  const minor = (v: string, field: string) => {
    const m = toMinor(v, d.currency);
    if (m === null) throw invalid(`Invalid amount for ${d.currency}`, [{ path: field, message: `Invalid amount for ${d.currency}` }]);
    return m;
  };
  const lia = liability(
    d.prizes.map((p, i) => ({ title: p.title, rank: p.rank, awardName: p.awardName, prizeType: p.prizeType, valueMinor: minor(p.value, `prizes.${i}.value`), quantity: p.quantity })),
    d.participantReward ? { title: d.participantReward.title, unitValueMinor: minor(d.participantReward.unitValue, "participantReward.unitValue"), cap: d.participantReward.cap, rewardType: d.participantReward.rewardType } : null,
    d.currency,
  );
  await tx.update(competitions).set({
    title: d.title, tagline: d.tagline, description: d.description, format: d.format, coverAssetId: d.coverAssetId ?? null,
    startAt: d.startAt ? new Date(d.startAt) : null, endAt: d.endAt ? new Date(d.endAt) : null, resultsBy: d.resultsBy ? new Date(d.resultsBy) : null,
    currency: d.currency, judgingMethod: d.judgingMethod, engagementMetric: d.judgingMethod === "engagement" ? d.engagementMetric : null,
    rubric: RUBRIC_METHODS.includes(d.judgingMethod) ? d.rubric : [], judgingConfig: d.judgingConfig, eligibility: d.eligibility, entryRules: d.entryRules,
    liabilityMinor: lia.totalMinor, riskTier: lia.overallTier,
  }).where(eq(competitions.id, f.c.id));

  // Prizes: upsert by id; a material change resets assurance (evidence must be re-reviewed).
  const keep = new Set<string>();
  for (const [i, p] of d.prizes.entries()) {
    const valueMinor = minor(p.value, `prizes.${i}.value`);
    const tier = prizeRiskTier(p.prizeType, valueMinor * p.quantity, d.currency);
    const values = {
      kind: p.kind, rank: p.kind === "rank" ? p.rank : null, awardName: p.kind === "award" ? p.awardName : null, title: p.title, description: p.description,
      prizeType: p.prizeType, valueMinor, quantity: p.quantity, fulfillmentMethod: p.fulfillmentMethod, deliveryDays: p.deliveryDays,
      claimWindowDays: p.claimWindowDays, shipsTo: p.shipsTo, taxResponsibility: p.taxResponsibility, restrictions: p.restrictions, riskTier: tier, position: i,
    };
    const existing = p.id ? f.prizes.find((x) => x.id === p.id) : undefined;
    if (p.id && !existing) throw invalid("Unknown prize", [{ path: `prizes.${i}.id`, message: "Not part of this competition" }]);
    if (existing) {
      const material = existing.valueMinor !== valueMinor || existing.prizeType !== p.prizeType || existing.quantity !== p.quantity;
      const hasEvidence = f.evidence.some((e) => e.prizeId === existing.id);
      await tx.update(competitionPrizes).set({
        ...values,
        ...(material && existing.assuranceStatus === "verified" ? { assuranceStatus: hasEvidence ? "evidence_submitted" as const : "none" as const, assuranceNote: "Prize changed after verification — needs re-review" } : {}),
      }).where(eq(competitionPrizes.id, existing.id));
      keep.add(existing.id);
    } else {
      const [row] = await tx.insert(competitionPrizes).values({ competitionId: f.c.id, ...values }).returning({ id: competitionPrizes.id });
      keep.add(row!.id);
    }
  }
  const removed = f.prizes.filter((p) => !keep.has(p.id)).map((p) => p.id);
  if (removed.length) await tx.delete(competitionPrizes).where(inArray(competitionPrizes.id, removed));

  // Participant reward
  const r = d.participantReward;
  if (r) {
    const unitValueMinor = minor(r.unitValue, "participantReward.unitValue");
    const tier = prizeRiskTier(r.rewardType === "physical" ? "physical" : "voucher", unitValueMinor * r.cap, d.currency);
    const values = {
      title: r.title, description: r.description, rewardType: r.rewardType, completionCriteria: r.completionCriteria, unitValueMinor, cap: r.cap,
      inventoryCommitted: r.inventoryCommitted, fulfillmentMethod: r.fulfillmentMethod, deliveryDays: r.deliveryDays, redeemWithinDays: r.redeemWithinDays, terms: r.terms, riskTier: tier,
    };
    if (f.reward) {
      const material = f.reward.unitValueMinor !== unitValueMinor || f.reward.cap !== r.cap || f.reward.inventoryCommitted !== r.inventoryCommitted;
      await tx.update(participantRewards).set({
        ...values,
        ...(material && f.reward.assuranceStatus === "verified" ? { assuranceStatus: f.evidence.some((e) => e.rewardId) ? "evidence_submitted" as const : "none" as const, assuranceNote: "Reward changed after verification — needs re-review" } : {}),
      }).where(eq(participantRewards.id, f.reward.id));
    } else {
      await tx.insert(participantRewards).values({ competitionId: f.c.id, ...values });
    }
  } else if (f.reward) {
    await tx.delete(participantRewards).where(eq(participantRewards.id, f.reward.id));
  }

  // Linked products (must belong to the business — checked again at launch for being live)
  const ids = [...new Set(d.linkedProductIds)];
  if (ids.length) {
    const own = await tx.select({ id: products.id }).from(products).where(and(inArray(products.id, ids), eq(products.businessId, f.c.businessId)));
    if (own.length !== ids.length) throw invalid("Link only your own products", [{ path: "linkedProductIds", message: "Invalid product" }]);
  }
  await tx.delete(competitionProducts).where(eq(competitionProducts.competitionId, f.c.id));
  if (ids.length) await tx.insert(competitionProducts).values(ids.map((productId) => ({ competitionId: f.c.id, productId })));
}

/** Write an immutable rules snapshot and bump the version. */
export async function snapshotRules(tx: Tx, f: FullCompetition, sponsor: string, actorId: string) {
  const draft = toDraft(f);
  const version = f.c.rulesVersion + 1;
  await tx.insert(competitionRuleVersions).values({ competitionId: f.c.id, version, snapshot: draft as unknown as Record<string, unknown>, officialRules: officialRules(draft, sponsor), createdBy: actorId });
  await tx.update(competitions).set({ rulesVersion: version }).where(eq(competitions.id, f.c.id));
  return version;
}

// ── Clock ──

/**
 * Apply time-driven transitions (idempotent). On close, freeze each entry's engagement snapshot
 * so engagement judging can't be influenced after the deadline.
 */
export async function syncClock(db: Db, c: Competition, now = new Date()): Promise<Competition> {
  if (!c.startAt || !c.endAt) return c;
  const next = clockStatus(c.status as CompetitionStatus, c.startAt, c.endAt, now);
  if (next === c.status) return c;
  return db.transaction(async (tx) => {
    const [updated] = await tx.update(competitions).set({ status: next }).where(and(eq(competitions.id, c.id), eq(competitions.status, c.status))).returning();
    if (!updated) return (await tx.select().from(competitions).where(eq(competitions.id, c.id)))[0]!;
    if (next === "submission_closed") {
      await tx.execute(sql`
        update ${competitionEntries} e set metric_snapshot = jsonb_build_object('likes', v.like_count, 'views', v.view_count, 'at', ${now.toISOString()}::text)
        from ${videos} v where v.id = e.video_id and e.competition_id = ${c.id} and e.metric_snapshot is null`);
    }
    return updated;
  });
}

/** Background tick: advance every competition whose clock has moved. */
export async function tickCompetitions(db: Db, now = new Date()) {
  const due = await db.select().from(competitions).where(and(inArray(competitions.status, ["scheduled", "active"]), sql`((${competitions.startAt} <= ${now} and ${competitions.status} = 'scheduled') or ${competitions.endAt} <= ${now})`));
  for (const c of due) await syncClock(db, c, now);
  return due.length;
}

// ── Eligibility ──

export async function entrantFor(db: Tx, userId: string, f: FullCompetition, excludeEntryId?: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw invalid("Unknown user");
  const [[follow], [member], [count], participants] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(and(eq(businessFollows.userId, userId), eq(businessFollows.businessId, f.c.businessId))),
    db.select({ n: sql<number>`count(*)::int` }).from(businessMembers).where(and(eq(businessMembers.userId, userId), eq(businessMembers.businessId, f.c.businessId), eq(businessMembers.status, "active"))),
    db.select({ n: sql<number>`count(*)::int` }).from(competitionEntries).where(and(
      eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.userId, userId), inArray(competitionEntries.status, ["submitted", "under_review", "accepted"]),
      excludeEntryId ? ne(competitionEntries.id, excludeEntryId) : undefined,
    )),
    participantCount(db, f.c.id),
  ]);
  return {
    userId, birthDate: new Date(`${u.birthDate}T00:00:00Z`), country: u.country, accountCreatedAt: u.createdAt, status: u.status,
    followsBusiness: (follow?.n ?? 0) > 0, isBusinessMember: (member?.n ?? 0) > 0, activeEntries: count?.n ?? 0, participants,
    isBusinessAccount: u.accountType === "business",
  };
}

export function rulesOf(f: FullCompetition) {
  const entryRules = f.c.entryRules as unknown as EntryRules;
  // Competitions created before the participant limit existed have no value stored: no limit.
  return { eligibility: f.c.eligibility as unknown as EligibilityRules, entryRules: { ...entryRules, maxParticipants: entryRules.maxParticipants ?? null } };
}

/** Statuses that hold a participant's place. Withdrawn and rejected entries give the place back. */
export const PLACE_HOLDING_STATUSES = ["submitted", "under_review", "accepted"] as const;

/** How many different people hold a place in a competition. */
export async function participantCount(db: Tx, competitionId: string) {
  return (await participantCounts(db, [competitionId])).get(competitionId) ?? 0;
}

export async function participantCounts(db: Tx, ids: string[]) {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const rows = await db.select({ id: competitionEntries.competitionId, n: sql<number>`count(distinct ${competitionEntries.userId})::int` })
    .from(competitionEntries).where(and(inArray(competitionEntries.competitionId, ids), inArray(competitionEntries.status, [...PLACE_HOLDING_STATUSES])))
    .groupBy(competitionEntries.competitionId);
  for (const r of rows) out.set(r.id, r.n);
  return out;
}

// ── Finalisation ──

export interface FinalizeOptions { awards: { prizeId: string; entryId: string }[] }

/**
 * Compute results and create awards in one transaction. Idempotent: the competition row is locked,
 * a finalized competition returns early, and award rows are protected by unique constraints.
 */
export async function finalize(db: Db, competitionId: string, actorId: string, opts: FinalizeOptions, now = new Date()) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${competitions} where id = ${competitionId} for update`);
    const f = (await loadFull(tx, competitionId))!;
    if (f.c.status === "finalized") return { alreadyFinalized: true };
    if (f.c.status !== "judging") throw conflict("Start judging before finalising results.");
    const rules = rulesOf(f);
    const cfg = judgingConfigSchema.parse(f.c.judgingConfig ?? {});
    const openAppeals = await tx.select({ id: competitionDisqualifications.id }).from(competitionDisqualifications)
      .where(and(eq(competitionDisqualifications.competitionId, f.c.id), isNotNull(competitionDisqualifications.appealedAt), isNull(competitionDisqualifications.decision)));
    if (openAppeals.length) throw conflict(`VYBE is still reviewing ${openAppeals.length} disqualification appeal${openAppeals.length === 1 ? "" : "s"}. Results can be finalised once ${openAppeals.length === 1 ? "it's" : "they're"} decided.`);

    const entries = await tx.select().from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.status, "accepted")));
    // Re-check eligibility at award time (age, country, account standing, team membership).
    const excluded: { entryId: string; reasons: string[] }[] = [];
    const eligible: typeof entries = [];
    for (const e of entries) {
      const who = await entrantFor(tx, e.userId, f);
      const res = evaluateEligibility({ eligibility: rules.eligibility, entryRules: { maxEntriesPerPerson: Number.MAX_SAFE_INTEGER } }, who, now);
      if (res.eligible) eligible.push(e);
      else excluded.push({ entryId: e.id, reasons: res.reasons.map((r) => r.code) });
    }

    // Scores
    let scored: { entryId: string; userId: string; score: number; submittedAt: Date }[];
    let method = f.c.judgingMethod;
    let evidence: Record<string, unknown> = { excluded };
    const method0 = f.c.judgingMethod as JudgingMethod;
    const jury = new Map<string, number>();
    if (method0 === "jury_rubric" || method0 === "hybrid") {
      const scores = await countedScores(tx, f, eligible.map((e) => e.id), cfg.panelOnly);
      const unscored = eligible.filter((e) => !scores.some((s) => s.entryId === e.id));
      if (unscored.length) throw conflict(`${unscored.length} accepted entr${unscored.length === 1 ? "y has" : "ies have"} not been scored yet.`);
      for (const e of eligible) jury.set(e.id, rubricScore(f.c.rubric, scores.filter((s) => s.entryId === e.id).map((s) => s.scores)) ?? 0);
      evidence = { ...evidence, judges: [...new Set(scores.map((s) => s.judgeUserId))].length, rubric: f.c.rubric, panelOnly: cfg.panelOnly };
    }
    const votes = new Map<string, number>();
    if (VOTE_METHODS.includes(method0)) {
      const tally = await voteTally(tx, f.c.id, now);
      if (tally.flagged.length && !f.c.votesReviewedAt) throw conflict(`Voting on ${tally.flagged.length} entr${tally.flagged.length === 1 ? "y was" : "ies were"} flagged for review. VYBE staff must review the votes before results are finalised.`);
      for (const [k, v] of tally.counts) votes.set(k, v);
      evidence = { ...evidence, votes: [...votes.values()].reduce((a, b) => a + b, 0), voteRules: cfg.voting, votesReviewedAt: f.c.votesReviewedAt };
    }
    if (method0 === "jury_rubric") {
      scored = eligible.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, score: jury.get(e.id) ?? 0 }));
    } else if (method0 === "hybrid") {
      const maxVotes = Math.max(0, ...eligible.map((e) => votes.get(e.id) ?? 0));
      scored = eligible.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, tiebreak: jury.get(e.id) ?? 0, score: hybridScore(jury.get(e.id) ?? 0, votes.get(e.id) ?? 0, maxVotes, cfg.weights) }));
      evidence = { ...evidence, weights: cfg.weights, maxVotes, tieBreak: "higher_jury_score_then_earliest" };
    } else if (method0 === "public_vote") {
      scored = eligible.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, score: votes.get(e.id) ?? 0 }));
    } else if (method0 === "objective") {
      const pending = eligible.filter((e) => e.objectiveStatus !== "verified" && e.objectiveStatus !== "rejected");
      if (pending.length) throw conflict(`Verify or reject the evidence for ${pending.length} entr${pending.length === 1 ? "y" : "ies"} first.`);
      const verified = eligible.filter((e) => e.objectiveStatus === "verified");
      for (const e of eligible) if (e.objectiveStatus === "rejected") excluded.push({ entryId: e.id, reasons: ["objective.evidence_rejected"] });
      scored = verified.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, score: objectiveScore(Number(e.verifiedValue), cfg.objective.direction) }));
      evidence = { ...evidence, objective: cfg.objective };
    } else if (f.c.judgingMethod === "engagement") {
      const metric = (f.c.engagementMetric ?? "likes") as "likes" | "views";
      scored = eligible.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt, score: e.metricSnapshot?.[metric] ?? 0 }));
      evidence = { ...evidence, metric, frozenAt: eligible[0]?.metricSnapshot?.at ?? null };
    } else {
      const policy = await policiesFor(tx, rules.eligibility.countries);
      if (policy.some((p) => !p.randomDrawAllowed)) throw conflict("Random draws aren't permitted in one of the eligible countries.");
      const seedHex = createHash("sha256").update(`${f.c.id}:${eligible.map((e) => e.id).sort().join(",")}`).digest("hex");
      const ordered = seededOrder(eligible.map((e) => ({ entryId: e.id, e })), parseInt(seedHex.slice(0, 8), 16));
      scored = ordered.map((o, i) => ({ entryId: o.e.id, userId: o.e.userId, submittedAt: o.e.submittedAt, score: ordered.length - i }));
      evidence = { ...evidence, seed: seedHex, algorithm: "mulberry32 over sha256(competitionId:sortedEntryIds)" };
      method = "random_draw";
    }

    const ranked = rankEntries(scored);
    const rankPrizes = f.prizes.filter((p) => p.kind === "rank");
    const winners = new Map<string, string>(); // entryId -> prizeId
    for (const p of rankPrizes) {
      const r = ranked.find((x) => x.rank === p.rank);
      if (r) winners.set(r.entryId, p.id);
    }

    // Special awards chosen by the sponsor (must target eligible accepted entries; one prize per person).
    const winnerUsers = new Set(ranked.filter((r) => winners.has(r.entryId)).map((r) => r.userId));
    const special: { prizeId: string; entry: (typeof eligible)[number] }[] = [];
    for (const a of opts.awards) {
      const prize = f.prizes.find((p) => p.id === a.prizeId && p.kind === "award");
      const entry = eligible.find((e) => e.id === a.entryId);
      if (!prize) throw invalid("That award isn't part of this competition.");
      if (!entry) throw invalid("Awards can only go to accepted, eligible entries.");
      if (winnerUsers.has(entry.userId)) throw invalid("Each person can win only one prize.");
      if (special.some((s) => s.prizeId === prize.id)) throw invalid("Each award can only go to one entry.");
      winnerUsers.add(entry.userId);
      special.push({ prizeId: prize.id, entry });
    }

    // Results (every ranked entry, for transparency) + awards (idempotent inserts)
    for (const r of ranked) {
      await tx.insert(competitionResults).values({
        competitionId: f.c.id, entryId: r.entryId, rank: r.rank, score: String(r.score), prizeId: winners.get(r.entryId) ?? null,
        rulesVersion: f.c.rulesVersion, method, evidence: { tieBreak: "earliest_submission", ...(r.rank === 1 ? evidence : {}) }, finalizedBy: actorId, finalizedAt: now,
      }).onConflictDoNothing();
      const prizeId = winners.get(r.entryId);
      if (prizeId) await tx.insert(competitionAwards).values({ competitionId: f.c.id, kind: "prize", prizeId, entryId: r.entryId, userId: r.userId }).onConflictDoNothing();
    }
    for (const s of special) {
      await tx.insert(competitionAwards).values({ competitionId: f.c.id, kind: "prize", prizeId: s.prizeId, entryId: s.entry.id, userId: s.entry.userId }).onConflictDoNothing();
    }
    let rewardsIssued = 0;
    let overCap = 0;
    if (f.reward) {
      const alloc = allocateParticipantRewards(eligible.map((e) => ({ entryId: e.id, userId: e.userId, submittedAt: e.submittedAt })), f.reward.cap);
      for (const a of alloc.awarded) {
        const ins = await tx.insert(competitionAwards).values({ competitionId: f.c.id, kind: "participant_reward", rewardId: f.reward.id, entryId: a.entryId, userId: a.userId }).onConflictDoNothing().returning();
        rewardsIssued += ins.length;
      }
      overCap = alloc.overCap.length;
    }
    await issueAllCases(tx, f.c.id, now);
    await tx.update(competitions).set({ status: "finalized", finalizedAt: now, finalizedBy: actorId }).where(eq(competitions.id, f.c.id));
    return { alreadyFinalized: false, ranked: ranked.length, prizesAwarded: winners.size + special.length, rewardsIssued, overCap, excluded: excluded.length };
  });
}

/**
 * Scores that count: when the competition uses an expert panel only, scores from active panel judges; otherwise
 * every judge's. Scores on entries a judge declared a conflict for never count.
 */
export async function countedScores(tx: Tx, f: FullCompetition, entryIds: string[], panelOnly: boolean) {
  if (!entryIds.length) return [];
  const scores = await tx.select().from(competitionScores).where(inArray(competitionScores.entryId, entryIds));
  const panel = await tx.select().from(competitionJudges).where(eq(competitionJudges.competitionId, f.c.id));
  return scores.filter((s) => {
    const j = panel.find((p) => p.userId === s.judgeUserId);
    if (j && (j.status !== "active" || j.conflictEntryIds.includes(s.entryId))) return false;
    if (panelOnly && !j) return false;
    return true;
  });
}

/** Valid votes per entry, and entries whose voting looks coordinated (see voteIntegrity). */
export async function voteTally(tx: Tx, competitionId: string, now = new Date()) {
  const rows = await tx.select({ entryId: competitionVotes.entryId, at: competitionVotes.createdAt, voterCreatedAt: users.createdAt }).from(competitionVotes)
    .innerJoin(users, eq(users.id, competitionVotes.voterUserId))
    .where(and(eq(competitionVotes.competitionId, competitionId), eq(competitionVotes.status, "valid")));
  const byEntry = new Map<string, { at: Date; voterCreatedAt: Date }[]>();
  for (const r of rows) byEntry.set(r.entryId, [...(byEntry.get(r.entryId) ?? []), r]);
  const counts = new Map<string, number>();
  const flagged: { entryId: string; reasons: string[] }[] = [];
  for (const [entryId, list] of byEntry) {
    counts.set(entryId, list.length);
    const integrity = voteIntegrity(list, now);
    if (integrity.flagged) flagged.push({ entryId, reasons: integrity.reasons });
  }
  return { counts, flagged };
}

// ── DTOs ──

export async function coverUrl(db: Tx, assetId: string | null) {
  if (!assetId) return null;
  const [a] = await db.select({ id: mediaAssets.id, status: mediaAssets.status }).from(mediaAssets).where(eq(mediaAssets.id, assetId)).limit(1);
  return a?.status === "ready" ? mediaUrl(a.id) : null;
}

/** Public-facing prize view: what winners get and how assured it is (never internal notes). */
export function publicPrize(p: typeof competitionPrizes.$inferSelect) {
  return {
    id: p.id, kind: p.kind, rank: p.rank, awardName: p.awardName, title: p.title, description: p.description, prizeType: p.prizeType,
    valueMinor: p.valueMinor, quantity: p.quantity, fulfillmentMethod: p.fulfillmentMethod, deliveryDays: p.deliveryDays, claimWindowDays: p.claimWindowDays,
    shipsTo: p.shipsTo, taxResponsibility: p.taxResponsibility, restrictions: p.restrictions, riskTier: p.riskTier,
    assurance: p.assuranceStatus === "verified" ? "verified" : "declared",
  };
}

export function publicReward(r: typeof participantRewards.$inferSelect | null) {
  if (!r) return null;
  return {
    id: r.id, title: r.title, description: r.description, rewardType: r.rewardType, completionCriteria: r.completionCriteria, unitValueMinor: r.unitValueMinor,
    cap: r.cap, fulfillmentMethod: r.fulfillmentMethod, deliveryDays: r.deliveryDays, redeemWithinDays: r.redeemWithinDays, terms: r.terms,
    assurance: r.assuranceStatus === "verified" ? "verified" : "declared",
  };
}

export async function sponsorOf(db: Tx, businessId: string) {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return b!;
}

export async function entryCounts(db: Tx, ids: string[]) {
  if (!ids.length) return new Map<string, { total: number; accepted: number; pending: number }>();
  const rows = await db.select({ id: competitionEntries.competitionId, status: competitionEntries.status, n: sql<number>`count(*)::int` })
    .from(competitionEntries).where(inArray(competitionEntries.competitionId, ids)).groupBy(competitionEntries.competitionId, competitionEntries.status);
  const out = new Map<string, { total: number; accepted: number; pending: number }>();
  for (const id of ids) {
    const mine = rows.filter((r) => r.id === id);
    out.set(id, {
      total: mine.filter((r) => r.status !== "withdrawn" && r.status !== "rejected").reduce((s, r) => s + r.n, 0),
      accepted: mine.find((r) => r.status === "accepted")?.n ?? 0,
      pending: mine.filter((r) => r.status === "submitted" || r.status === "under_review").reduce((s, r) => s + r.n, 0),
    });
  }
  return out;
}


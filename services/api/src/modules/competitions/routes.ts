import { assuranceEvidence, businesses, categories, competitionAwards, competitionEntries, competitionPrizes, competitionResults, competitionRuleVersions, competitionScores, competitions, mediaAssets, participantRewards, userProfiles, videos, competitionDisqualifications, competitionJudges, competitionVotes, shareEvents, shareVisits, videoMetricsDaily } from "@vybe/db";
import {
  canTransitionEntry, checkEntryVideo, competitionDraftSchema, createCompetitionSchema, enterCompetitionSchema,
  evaluateEligibility, officialRules, participantPlaces, scoreEntrySchema, submitCompetitionSchema, type EntryStatus,
  judgingConfigSchema, RUBRIC_METHODS, tieRuleText, VOTE_METHODS, type JudgingMethod,
} from "@vybe/domain";
import { and, asc, desc, eq, inArray, notInArray, sql, gte } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { mediaUrl } from "../../lib/media-url";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../../lib/session";
import type { ModulePlugin } from "../types";
import { hydrate, publicEligibility, videoSelect } from "../videos/query";
import { loadProducts, publicProduct } from "../catalog/service";
import { createReservations } from "../fulfillment/service";
import { notify } from "../../lib/notify";
import { requireStepUp, staffGate } from "../../lib/guards";
import {
  coverUrl, entrantFor, entryCounts, finalize, loadFull, participantCount, participantCounts, publicPrize, publicReward, rulesOf, runLaunchCheck, saveDraft,
  snapshotRules, sponsorOf, syncClock, toDraft, type FullCompetition,
} from "./service";

const idParam = z.object({ id: z.string().uuid() });
const PUBLIC_STATUSES = ["scheduled", "active", "submission_closed", "judging", "finalized"] as const;

export const competitionRoutes: ModulePlugin = async (app, { db }) => {
  /** Load + clock-sync; business access optional. */
  async function load(id: string) {
    const f = await loadFull(db, id);
    if (!f) throw notFound("Competition");
    const synced = await syncClock(db, f.c);
    if (synced.status !== f.c.status) f.c = synced;
    return f;
  }

  async function manageAccess(req: AnyRequest, f: FullCompetition, permission: "campaigns.manage" | "competitions.judge" | null = "campaigns.manage") {
    return requireBusinessAccess(db, req, f.c.businessId, permission ?? undefined);
  }

  async function activePanelJudge(competitionId: string, userId: string) {
    const [j] = await db.select().from(competitionJudges).where(and(eq(competitionJudges.competitionId, competitionId), eq(competitionJudges.userId, userId), eq(competitionJudges.status, "active")));
    return j ?? null;
  }

  /**
   * Who may score: an active invited panel judge who has declared conflicts (and isn't conflicted on this entry),
   * or — unless the competition is panel-only — a team member with the judge permission.
   */
  async function judgeAccess(req: AnyRequest, f: FullCompetition, entryId: string) {
    const user = requireUser(req);
    const panel = await activePanelJudge(f.c.id, user.id);
    if (panel) {
      if (!panel.declaredAt) throw conflict("Declare any conflicts of interest before scoring.");
      if (panel.conflictEntryIds.includes(entryId)) throw forbidden("You declared a conflict of interest for this entry, so you can't score it.");
      return;
    }
    const cfg = judgingConfigSchema.parse(f.c.judgingConfig ?? {});
    await manageAccess(req, f, "competitions.judge");
    if (cfg.panelOnly) throw forbidden("Only the invited expert panel scores this competition.");
  }

  function requireDraft(f: FullCompetition) {
    if (f.c.status !== "draft") throw conflict("Only draft competitions can be edited. Published rules are locked so entrants are treated fairly.");
  }

  // ───────────── Studio: create & edit ─────────────

  app.post("/businesses/:id/competitions", { schema: { tags: ["competitions"], params: idParam, body: createCompetitionSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    if (access.business.status !== "active") throw forbidden("Suspended businesses can't create competitions.");
    if (access.business.competitionsFrozenAt) throw forbidden(`New competitions are paused: ${access.business.competitionsFrozenReason ?? "outstanding prize obligations"} Deliver outstanding prizes or contact support to appeal.`);
    const country = access.business.country;
    const currency = { US: "USD", GB: "GBP", DE: "EUR", AE: "AED", PK: "PKR", IN: "INR", BR: "BRL" }[country] ?? "USD";
    const [c] = await db.insert(competitions).values({
      businessId: access.businessId, title: req.body.title, format: req.body.format, currency, judgingMethod: "jury_rubric",
      rubric: [{ key: "creativity", label: "Creativity", weight: 40 }, { key: "brief_fit", label: "Fit with the brief", weight: 40 }, { key: "quality", label: "Video quality", weight: 20 }],
      eligibility: { minAge: 18, maxAge: null, countries: [country], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: null, requireProductTag: false, newVideosOnly: true, minDurationSec: 3, maxDurationSec: 180, instructions: "Post a short video that answers the brief.", autoAccept: false },
      createdAt: new Date(),
    }).returning();
    await audit(db, req, { action: "competition.created", targetType: "competition", targetId: c!.id, businessId: access.businessId, metadata: { format: req.body.format } });
    return reply.status(201).send({ competition: { id: c!.id } });
  });

  app.get("/businesses/:id/competitions", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    if (!["campaigns.manage", "competitions.judge", "analytics.view"].some((p) => access.permissions.has(p as never))) throw forbidden();
    const rows = await db.select().from(competitions).where(eq(competitions.businessId, access.businessId)).orderBy(desc(competitions.updatedAt));
    const synced = await Promise.all(rows.map((c) => syncClock(db, c)));
    const counts = await entryCounts(db, synced.map((c) => c.id));
    return {
      data: synced.map((c) => ({
        id: c.id, title: c.title, format: c.format, status: c.status, startAt: c.startAt, endAt: c.endAt, resultsBy: c.resultsBy, currency: c.currency,
        liabilityMinor: c.liabilityMinor, riskTier: c.riskTier, reviewNote: c.reviewNote, entries: counts.get(c.id),
      })),
      permissions: { canManage: access.permissions.has("campaigns.manage"), canJudge: access.permissions.has("competitions.judge") },
    };
  });

  app.get("/competitions/:id/manage", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    const access = await manageAccess(req, f, null);
    const [check, counts, versions, evidenceAssets, people] = await Promise.all([
      runLaunchCheck(db, f),
      entryCounts(db, [f.c.id]),
      db.select({ version: competitionRuleVersions.version, createdAt: competitionRuleVersions.createdAt }).from(competitionRuleVersions).where(eq(competitionRuleVersions.competitionId, f.c.id)),
      f.evidence.length ? db.select().from(mediaAssets).where(inArray(mediaAssets.id, f.evidence.map((e) => e.mediaAssetId))) : Promise.resolve([]),
      participantCount(db, f.c.id),
    ]);
    return {
      competition: {
        id: f.c.id, status: f.c.status, rulesVersion: f.c.rulesVersion, reviewNote: f.c.reviewNote, publishedAt: f.c.publishedAt, finalizedAt: f.c.finalizedAt,
        cancelReason: f.c.cancelReason, coverUrl: await coverUrl(db, f.c.coverAssetId), liabilityMinor: f.c.liabilityMinor, riskTier: f.c.riskTier,
      },
      draft: toDraft(f),
      prizes: f.prizes.map((p) => ({ id: p.id, riskTier: p.riskTier, assuranceStatus: p.assuranceStatus, assuranceNote: p.assuranceNote })),
      reward: f.reward ? { id: f.reward.id, riskTier: f.reward.riskTier, assuranceStatus: f.reward.assuranceStatus, assuranceNote: f.reward.assuranceNote } : null,
      evidence: f.evidence.map((e) => ({ id: e.id, prizeId: e.prizeId, rewardId: e.rewardId, evidenceType: e.evidenceType, note: e.note, createdAt: e.createdAt, url: evidenceAssets.find((a) => a.id === e.mediaAssetId) ? mediaUrl(e.mediaAssetId) : null })),
      launch: check,
      entries: counts.get(f.c.id),
      participants: people,
      places: participantPlaces(rulesOf(f).entryRules.maxParticipants, people),
      ruleVersions: versions,
      permissions: { canManage: access.permissions.has("campaigns.manage") && access.business.status === "active", canJudge: access.permissions.has("competitions.judge") },
    };
  });

  app.patch("/competitions/:id", { schema: { tags: ["competitions"], params: idParam, body: competitionDraftSchema.partial() } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    requireDraft(f);
    const merged = competitionDraftSchema.safeParse({ ...toDraft(f), ...req.body });
    if (!merged.success) throw invalid("Please check the highlighted fields", merged.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    if (merged.data.coverAssetId) {
      const [a] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, merged.data.coverAssetId)).limit(1);
      if (!a || a.kind !== "image" || a.status !== "ready" || a.businessId !== f.c.businessId) throw invalid("Cover must be an image uploaded for this business", [{ path: "coverAssetId", message: "Invalid image" }]);
    }
    await db.transaction((tx) => saveDraft(tx, f, merged.data));
    const fresh = (await loadFull(db, f.c.id))!;
    return { draft: toDraft(fresh), launch: await runLaunchCheck(db, fresh), prizes: fresh.prizes.map((p) => ({ id: p.id, riskTier: p.riskTier, assuranceStatus: p.assuranceStatus })) };
  });

  app.get("/competitions/:id/launch-check", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f, null);
    return runLaunchCheck(db, f);
  });

  // ───────────── Assurance evidence ─────────────

  app.post("/competitions/:id/evidence", {
    schema: {
      tags: ["competitions"], params: idParam,
      body: z.object({
        prizeId: z.string().uuid().nullable().optional(), forReward: z.boolean().default(false), mediaAssetId: z.string().uuid(),
        evidenceType: z.enum(["invoice", "inventory_photo", "funding_confirmation", "provider_confirmation"]), note: z.string().trim().max(500).default(""),
      }),
    },
  }, async (req, reply) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    if (!["draft", "review_pending"].includes(f.c.status)) throw conflict("Evidence can be added before the competition is published.");
    const { prizeId, forReward, mediaAssetId, evidenceType, note } = req.body;
    if (!!prizeId === forReward) throw invalid("Attach evidence to one prize or to the participant reward.");
    const [a] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, mediaAssetId)).limit(1);
    if (!a || a.kind !== "image" || a.status !== "ready" || a.businessId !== f.c.businessId) throw invalid("Evidence must be an image uploaded for this business.");
    if (prizeId && !f.prizes.some((p) => p.id === prizeId)) throw notFound("Prize");
    if (forReward && !f.reward) throw notFound("Participant reward");
    await db.transaction(async (tx) => {
      await tx.insert(assuranceEvidence).values({ competitionId: f.c.id, prizeId: prizeId ?? null, rewardId: forReward ? f.reward!.id : null, mediaAssetId, evidenceType, note, uploadedBy: req.user!.id });
      if (prizeId) await tx.update(competitionPrizes).set({ assuranceStatus: "evidence_submitted", assuranceNote: null }).where(eq(competitionPrizes.id, prizeId));
      else await tx.update(participantRewards).set({ assuranceStatus: "evidence_submitted", assuranceNote: null }).where(eq(participantRewards.id, f.reward!.id));
    });
    await audit(db, req, { action: "competition.evidence_added", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { evidenceType, prizeId: prizeId ?? null, reward: forReward } });
    return reply.status(201).send({ ok: true });
  });

  // ───────────── Submit / publish ─────────────

  app.post("/competitions/:id/submit", { schema: { tags: ["competitions"], params: idParam, body: submitCompetitionSchema } }, async (req) => {
    const f = await load(req.params.id);
    const access = await manageAccess(req, f);
    requireDraft(f);
    if (access.business.status !== "active") throw forbidden("Suspended businesses can't publish competitions.");
    if (access.business.competitionsFrozenAt) throw forbidden(`New competitions are paused: ${access.business.competitionsFrozenReason ?? "outstanding prize obligations"} Deliver outstanding prizes or contact support to appeal.`);
    const check = await runLaunchCheck(db, f);
    if (!check.ready) throw invalid("This competition isn't ready to launch yet.", check.issues.map((i) => ({ path: i.field, message: i.message })));
    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const version = await snapshotRules(tx, f, access.business.name, req.user!.id);
      const status = check.requiresReview ? "review_pending" : f.c.startAt! <= now ? "active" : "scheduled";
      await tx.update(competitions).set({
        status, submittedBy: req.user!.id, submittedAt: now, reviewNote: null, ...(status === "review_pending" ? {} : { publishedAt: now }),
      }).where(eq(competitions.id, f.c.id));
      if (status !== "review_pending") await createReservations(tx, (await loadFull(tx, f.c.id))!, null);
      return { status, version };
    });
    await audit(db, req, { action: "competition.submitted", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { ...result, confirmations: req.body.confirmations, liabilityMinor: check.liability.totalMinor, tier: check.liability.overallTier } });
    return result;
  });

  app.post("/competitions/:id/withdraw-review", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    if (f.c.status !== "review_pending") throw conflict("This competition isn't waiting for review.");
    await db.update(competitions).set({ status: "draft" }).where(eq(competitions.id, f.c.id));
    await audit(db, req, { action: "competition.review_withdrawn", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId });
    return { status: "draft" };
  });

  app.post("/competitions/:id/cancel", { schema: { tags: ["competitions"], params: idParam, body: z.object({ reason: z.string().trim().min(10, "Explain why (shown to entrants)").max(500) }) } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    if (["finalized", "archived", "cancelled"].includes(f.c.status)) throw conflict("This competition can't be cancelled.");
    await db.update(competitions).set({ status: "cancelled", cancelledAt: new Date(), cancelReason: req.body.reason }).where(eq(competitions.id, f.c.id));
    await audit(db, req, { action: "competition.cancelled", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { reason: req.body.reason, previousStatus: f.c.status } });
    return { status: "cancelled" };
  });

  /**
   * Change how many people can take part, also after launch. The sponsor's team or VYBE staff can do it; the limit can't
   * drop below the people already taking part. A published competition gets a new rules version so entrants see the change.
   */
  app.put("/competitions/:id/participant-limit", {
    schema: {
      tags: ["competitions"], params: idParam,
      body: z.object({ maxParticipants: z.number().int().min(1, "Allow at least 1 participant").max(1_000_000).nullable(), reason: z.string().trim().max(500).default("") }),
    },
  }, async (req) => {
    const user = requireUser(req);
    const f = await load(req.params.id);
    const staff = user.platformRole === "moderator" || user.platformRole === "admin";
    if (staff) staffGate(req, !!(req.server as unknown as { requireStaffMfa?: boolean }).requireStaffMfa);
    else await manageAccess(req, f);
    if (!["draft", "review_pending", "scheduled", "active"].includes(f.c.status)) throw conflict("The participant limit can only change before entries close.");
    const limit = req.body.maxParticipants;
    const winnerSlots = f.prizes.reduce((sum, p) => sum + p.quantity, 0);
    if (limit !== null && limit < winnerSlots) throw invalid(`Allow at least ${winnerSlots} participants so every prize can be won.`, [{ path: "maxParticipants", message: "Too low" }]);
    const previous = rulesOf(f).entryRules.maxParticipants;
    const { taken, rulesVersion } = await db.transaction(async (tx) => {
      // Same lock as entering, so nobody can take a place while the limit changes.
      await tx.execute(sql`select id from ${competitions} where id = ${f.c.id} for update`);
      const taken = await participantCount(tx, f.c.id);
      if (limit !== null && limit < taken) throw conflict(`${taken} ${taken === 1 ? "person is" : "people are"} already taking part. Set the limit to ${taken} or more.`);
      await tx.update(competitions).set({ entryRules: { ...rulesOf(f).entryRules, maxParticipants: limit } }).where(eq(competitions.id, f.c.id));
      let rulesVersion = f.c.rulesVersion;
      if (f.c.rulesVersion > 0) {
        const fresh = (await loadFull(tx, f.c.id))!;
        rulesVersion = await snapshotRules(tx, fresh, (await sponsorOf(tx, f.c.businessId)).name, user.id);
      }
      return { taken, rulesVersion };
    });
    await audit(db, req, {
      action: "competition.participant_limit_changed", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId,
      metadata: { from: previous, to: limit, participants: taken, byStaff: staff, reason: req.body.reason || null, rulesVersion },
    });
    return { maxParticipants: limit, places: participantPlaces(limit, taken), rulesVersion };
  });

  // ───────────── Entries: studio review ─────────────

  app.get("/competitions/:id/review-entries", { schema: { tags: ["competitions"], params: idParam, querystring: z.object({ status: z.enum(["all", "pending", "accepted", "rejected"]).default("all") }) } }, async (req) => {
    const f = await load(req.params.id);
    const access = await manageAccess(req, f, null).catch(() => null);
    const panelJudge = access ? null : await activePanelJudge(f.c.id, requireUser(req).id);
    if (!access && !panelJudge) throw notFound("Competition");
    if (access && !access.permissions.has("campaigns.manage") && !access.permissions.has("competitions.judge")) throw forbidden();
    // Invited expert judges only see accepted entries (no eligibility data).
    const st = panelJudge ? "accepted" : req.query.status;
    const rows = await db.select({ e: competitionEntries, p: userProfiles }).from(competitionEntries)
      .innerJoin(userProfiles, eq(userProfiles.userId, competitionEntries.userId))
      .where(and(eq(competitionEntries.competitionId, f.c.id),
        st === "pending" ? inArray(competitionEntries.status, ["submitted", "under_review"]) : st === "all" ? notInArray(competitionEntries.status, ["withdrawn"]) : eq(competitionEntries.status, st)))
      .orderBy(asc(competitionEntries.submittedAt));
    const vids = rows.length ? await videoSelect(db).where(inArray(videos.id, rows.map((r) => r.e.videoId))) : [];
    const vdtos = await hydrate(db, req.user, vids);
    const scores = rows.length ? await db.select().from(competitionScores).where(inArray(competitionScores.entryId, rows.map((r) => r.e.id))) : [];
    const ids = rows.length ? rows.map((r) => r.e.id) : ["00000000-0000-0000-0000-000000000000"];
    const [voteRows, dqs] = await Promise.all([
      panelJudge ? Promise.resolve([]) : db.select({ entryId: competitionVotes.entryId, n: sql<number>`count(*) filter (where ${competitionVotes.status} = 'valid')::int` }).from(competitionVotes).where(inArray(competitionVotes.entryId, ids)).groupBy(competitionVotes.entryId),
      panelJudge ? Promise.resolve([]) : db.select().from(competitionDisqualifications).where(inArray(competitionDisqualifications.entryId, ids)),
    ]);
    const conflicted = new Set(panelJudge?.conflictEntryIds ?? []);
    return {
      rubric: f.c.rubric, judgingMethod: f.c.judgingMethod, engagementMetric: f.c.engagementMetric, judgingConfig: judgingConfigSchema.parse(f.c.judgingConfig ?? {}),
      viewerRole: panelJudge ? "panel_judge" : "team", canScore: panelJudge ? panelJudge.declaredAt !== null : !!access?.permissions.has("competitions.judge"),
      conflictsDeclared: panelJudge ? panelJudge.declaredAt !== null : null,
      data: rows.map(({ e, p }) => {
        const mine = scores.find((s) => s.entryId === e.id && s.judgeUserId === req.user!.id);
        const all = scores.filter((s) => s.entryId === e.id);
        const dq = dqs.find((d) => d.entryId === e.id);
        return {
          votes: panelJudge ? null : voteRows.find((v) => v.entryId === e.id)?.n ?? 0,
          conflicted: conflicted.has(e.id),
          objective: e.objectiveStatus ? { claimedValue: e.claimedValue, evidenceNote: e.evidenceNote, status: e.objectiveStatus, verifiedValue: e.verifiedValue, note: e.verificationNote } : null,
          disqualification: dq ? { id: dq.id, rule: dq.rule, reason: dq.reason, appealed: !!dq.appealedAt, decision: dq.decision } : null,
          id: e.id, status: e.status, submittedAt: e.submittedAt, rejectionReason: e.rejectionReason, eligibility: panelJudge ? null : e.eligibilitySnapshot, metricSnapshot: e.metricSnapshot,
          entrant: { handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl },
          video: vdtos.find((v) => v.id === e.videoId) ?? null, productId: e.productId,
          myScore: mine ? { scores: mine.scores, comment: mine.comment } : null, judgeCount: all.length,
        };
      }),
    };
  });

  app.post("/entries/:id/review", { schema: { tags: ["competitions"], params: idParam, body: z.object({ decision: z.enum(["accept", "reject"]), reason: z.string().trim().max(500).optional() }) } }, async (req) => {
    const [e] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, req.params.id)).limit(1);
    if (!e) throw notFound("Entry");
    const f = await load(e.competitionId);
    await manageAccess(req, f);
    if (!["active", "submission_closed", "judging"].includes(f.c.status)) throw conflict("Entries can't be reviewed at this stage.");
    const to: EntryStatus = req.body.decision === "accept" ? "accepted" : "rejected";
    if (!canTransitionEntry(e.status as EntryStatus, to)) throw conflict(`An entry that is ${e.status} can't be ${to}.`);
    if (to === "rejected" && (!req.body.reason || req.body.reason.length < 5)) throw invalid("Give the entrant a reason for rejecting their entry.", [{ path: "reason", message: "Required" }]);
    await db.update(competitionEntries).set({ status: to, rejectionReason: to === "rejected" ? req.body.reason! : null, reviewedBy: req.user!.id, reviewedAt: new Date() }).where(eq(competitionEntries.id, e.id));
    await audit(db, req, { action: `entry.${to}`, targetType: "competition_entry", targetId: e.id, businessId: f.c.businessId, metadata: { competitionId: f.c.id, from: e.status } });
    await notify(db, [e.userId], {
      type: `entry.${to}`, title: to === "accepted" ? `Your entry to ${f.c.title} was accepted` : `Your entry to ${f.c.title} wasn't accepted`,
      body: to === "rejected" ? `Reason: ${req.body.reason}` : "Good luck!", link: "/me/entries", dedupeKey: `entry:${e.id}:${to}`,
    });
    return { status: to };
  });

  app.post("/competitions/:id/start-judging", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    if (f.c.status !== "submission_closed") throw conflict(f.c.status === "active" ? "Entries are still open." : "Judging can't start at this stage.");
    const counts = (await entryCounts(db, [f.c.id])).get(f.c.id)!;
    if (counts.pending > 0) throw conflict(`Review the ${counts.pending} pending entr${counts.pending === 1 ? "y" : "ies"} first.`);
    await db.update(competitions).set({ status: "judging" }).where(eq(competitions.id, f.c.id));
    await audit(db, req, { action: "competition.judging_started", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId });
    return { status: "judging" };
  });

  app.put("/entries/:id/score", { schema: { tags: ["competitions"], params: idParam, body: scoreEntrySchema } }, async (req) => {
    const [e] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, req.params.id)).limit(1);
    if (!e) throw notFound("Entry");
    const f = await load(e.competitionId);
    await judgeAccess(req, f, e.id);
    if (!RUBRIC_METHODS.includes(f.c.judgingMethod as JudgingMethod)) throw conflict("This competition isn't judged by a jury.");
    if (f.c.status !== "judging") throw conflict("Scoring opens when judging starts.");
    if (e.status !== "accepted") throw conflict("Only accepted entries can be scored.");
    const keys = f.c.rubric.map((r) => r.key).sort();
    if (JSON.stringify(Object.keys(req.body.scores).sort()) !== JSON.stringify(keys)) throw invalid("Score every criterion (0–10).", [{ path: "scores", message: `Expected: ${keys.join(", ")}` }]);
    await db.insert(competitionScores).values({ entryId: e.id, judgeUserId: req.user!.id, scores: req.body.scores, comment: req.body.comment ?? null })
      .onConflictDoUpdate({ target: [competitionScores.entryId, competitionScores.judgeUserId], set: { scores: req.body.scores, comment: req.body.comment ?? null } });
    await audit(db, req, { action: "entry.scored", targetType: "competition_entry", targetId: e.id, businessId: f.c.businessId, metadata: { scores: req.body.scores } });
    return { ok: true };
  });

  app.post("/competitions/:id/finalize", { schema: { tags: ["competitions"], params: idParam, body: z.object({ awards: z.array(z.object({ prizeId: z.string().uuid(), entryId: z.string().uuid() })).max(20).default([]) }) } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f);
    requireStepUp(req);
    const res = await finalize(db, f.c.id, req.user!.id, { awards: req.body.awards });
    if (!res.alreadyFinalized) {
      await audit(db, req, { action: "competition.finalized", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: res as Record<string, unknown> });
      const entrants = await db.selectDistinct({ userId: competitionEntries.userId }).from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.status, "accepted")));
      await notify(db, entrants.map((x) => x.userId), { type: "competition.results", title: `Results are in: ${f.c.title}`, body: "See the winners and how you placed.", link: `/c/${f.c.id}`, dedupeKey: `results:${f.c.id}` });
    }
    return res;
  });

  // ───────────── Public ─────────────

  app.get("/competitions", {
    schema: { tags: ["competitions"], querystring: z.object({ status: z.enum(["active", "upcoming", "ended", "all"]).default("active"), category: z.string().max(40).optional(), eligibleOnly: z.coerce.boolean().optional(), business: z.string().uuid().optional() }) },
  }, async (req) => {
    const { status, category, eligibleOnly, business } = req.query;
    const statuses = status === "active" ? ["active"] : status === "upcoming" ? ["scheduled"] : status === "ended" ? ["submission_closed", "judging", "finalized"] : [...PUBLIC_STATUSES];
    const rows = await db.select({ c: competitions, b: businesses, cat: categories }).from(competitions)
      .innerJoin(businesses, eq(businesses.id, competitions.businessId)).leftJoin(categories, eq(categories.id, businesses.categoryId))
      .where(and(inArray(competitions.status, [...PUBLIC_STATUSES, "scheduled"]), eq(businesses.status, "active"), category ? eq(categories.slug, category) : undefined, business ? eq(competitions.businessId, business) : undefined))
      .orderBy(asc(competitions.endAt)).limit(100);
    const synced = await Promise.all(rows.map(async (r) => ({ ...r, c: await syncClock(db, r.c) })));
    const visible = synced.filter((r) => statuses.includes(r.c.status) && (!eligibleOnly || !req.user || ((r.c.eligibility as { countries: string[] }).countries.includes(req.user.country))));
    const ids = visible.map((r) => r.c.id);
    const [prizes, rewards, counts, people] = await Promise.all([
      ids.length ? db.select().from(competitionPrizes).where(inArray(competitionPrizes.competitionId, ids)).orderBy(asc(competitionPrizes.position)) : Promise.resolve([]),
      ids.length ? db.select().from(participantRewards).where(inArray(participantRewards.competitionId, ids)) : Promise.resolve([]),
      entryCounts(db, ids),
      participantCounts(db, ids),
    ]);
    return {
      data: await Promise.all(visible.map(async ({ c, b, cat }) => ({
        id: c.id, title: c.title, tagline: c.tagline, format: c.format, status: c.status, startAt: c.startAt, endAt: c.endAt, resultsBy: c.resultsBy, currency: c.currency,
        coverUrl: await coverUrl(db, c.coverAssetId), judgingMethod: c.judgingMethod, countries: (c.eligibility as { countries: string[] }).countries,
        business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, verificationStatus: b.verificationStatus }, category: cat?.name ?? null,
        prizes: prizes.filter((p) => p.competitionId === c.id).map(publicPrize),
        reward: publicReward(rewards.find((r) => r.competitionId === c.id) ?? null),
        entries: counts.get(c.id)?.total ?? 0,
        places: participantPlaces((c.entryRules as { maxParticipants?: number | null }).maxParticipants, people.get(c.id) ?? 0),
      }))),
    };
  });

  app.get("/competitions/:id", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    const viewer = req.user;
    let isTeam = false;
    if (!(PUBLIC_STATUSES as readonly string[]).includes(f.c.status) && f.c.status !== "cancelled") {
      const access = viewer ? await requireBusinessAccess(db, req, f.c.businessId).catch(() => null) : null;
      const staff = viewer?.platformRole === "moderator" || viewer?.platformRole === "admin";
      if (!access && !(staff && f.c.status === "review_pending")) throw notFound("Competition");
      isTeam = true;
    }
    const b = await sponsorOf(db, f.c.businessId);
    if (b.status !== "active" && !isTeam) throw notFound("Competition");
    const [ruleRow] = f.c.rulesVersion
      ? await db.select().from(competitionRuleVersions).where(and(eq(competitionRuleVersions.competitionId, f.c.id), eq(competitionRuleVersions.version, f.c.rulesVersion)))
      : [];
    const counts = (await entryCounts(db, [f.c.id])).get(f.c.id)!;
    const people = await participantCount(db, f.c.id);
    const linked = (await loadProducts(db, f.productIds, viewer?.country ?? null)).filter((p) => p.status === "active").map(publicProduct);
    const rules = rulesOf(f);
    let viewerState: Record<string, unknown> | null = null;
    if (viewer) {
      const who = await entrantFor(db, viewer.id, f);
      const elig = evaluateEligibility(rules, who, new Date());
      const mine = await db.select().from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.userId, viewer.id))).orderBy(desc(competitionEntries.submittedAt));
      const awards = await db.select().from(competitionAwards).where(and(eq(competitionAwards.competitionId, f.c.id), eq(competitionAwards.userId, viewer.id)));
      viewerState = {
        eligibility: { eligible: elig.eligible, reasons: elig.reasons },
        entries: mine.map((e) => ({ id: e.id, status: e.status, videoId: e.videoId, submittedAt: e.submittedAt, rejectionReason: e.rejectionReason, objectiveStatus: e.objectiveStatus })),
        awards: awards.map((a) => ({ kind: a.kind, prizeId: a.prizeId, status: a.status })),
      };
    }
    return {
      competition: {
        id: f.c.id, title: f.c.title, tagline: f.c.tagline, description: f.c.description, format: f.c.format, status: f.c.status,
        startAt: f.c.startAt, endAt: f.c.endAt, resultsBy: f.c.resultsBy, currency: f.c.currency, coverUrl: await coverUrl(db, f.c.coverAssetId),
        judgingMethod: f.c.judgingMethod, engagementMetric: f.c.engagementMetric, rubric: f.c.rubric, eligibility: rules.eligibility,
        judgingConfig: judgingConfigSchema.parse(f.c.judgingConfig ?? {}), tieRule: tieRuleText(f.c.judgingMethod as JudgingMethod),
        entryRules: { ...rules.entryRules, autoAccept: undefined }, rulesVersion: f.c.rulesVersion, cancelReason: f.c.cancelReason, finalizedAt: f.c.finalizedAt,
        officialRules: ruleRow?.officialRules ?? officialRules(toDraft(f), b.name),
        business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, verificationStatus: b.verificationStatus },
        prizes: f.prizes.map(publicPrize), reward: publicReward(f.reward), products: linked, entries: counts.total,
        places: participantPlaces(rules.entryRules.maxParticipants, people),
      },
      viewer: viewerState,
      preview: isTeam,
    };
  });

  app.get("/competitions/:id/gallery", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    if (!(PUBLIC_STATUSES as readonly string[]).includes(f.c.status)) throw notFound("Competition");
    const rows = await db.select({ videoId: competitionEntries.videoId, entryId: competitionEntries.id }).from(competitionEntries)
      .where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.status, "accepted"))).orderBy(desc(competitionEntries.submittedAt)).limit(60);
    const vids = rows.length ? await videoSelect(db).where(and(inArray(videos.id, rows.map((r) => r.videoId)), publicEligibility(req.user, req.user?.country ?? null))) : [];
    const data = await hydrate(db, req.user, vids);
    return { data, entries: rows.filter((r) => data.some((v) => v.id === r.videoId)).map((r) => ({ entryId: r.entryId, videoId: r.videoId })) };
  });

  /** One accepted entry, for its shareable "vote for me" page. */
  app.get("/competitions/:id/entries/:entryId/public", { schema: { tags: ["competitions"], params: z.object({ id: z.string().uuid(), entryId: z.string().uuid() }) } }, async (req) => {
    const f = await load(req.params.id);
    if (!(PUBLIC_STATUSES as readonly string[]).includes(f.c.status)) throw notFound("Entry");
    const b = await sponsorOf(db, f.c.businessId);
    if (b.status !== "active") throw notFound("Entry");
    const [row] = await db.select({ videoId: competitionEntries.videoId }).from(competitionEntries)
      .where(and(eq(competitionEntries.id, req.params.entryId), eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.status, "accepted")));
    if (!row) throw notFound("Entry");
    const vids = await videoSelect(db).where(and(eq(videos.id, row.videoId), publicEligibility(req.user, req.user?.country ?? null)));
    const [video] = await hydrate(db, req.user, vids);
    if (!video) throw notFound("Entry");
    return {
      entry: { id: req.params.entryId },
      video,
      competition: {
        id: f.c.id, title: f.c.title, tagline: f.c.tagline, status: f.c.status, endAt: f.c.endAt, currency: f.c.currency, coverUrl: await coverUrl(db, f.c.coverAssetId),
        judgingMethod: f.c.judgingMethod, votingOpen: f.c.status === "active" && VOTE_METHODS.includes(f.c.judgingMethod as JudgingMethod),
        business: { name: b.name, slug: b.slug, logoUrl: b.logoUrl }, prizes: f.prizes.map(publicPrize), reward: publicReward(f.reward),
      },
    };
  });

  app.get("/competitions/:id/results", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    if (f.c.status !== "finalized" && f.c.status !== "archived") return { finalized: false, winners: [], participantRewards: 0 };
    const rows = await db.select({ r: competitionResults, e: competitionEntries, p: userProfiles }).from(competitionResults)
      .innerJoin(competitionEntries, eq(competitionEntries.id, competitionResults.entryId))
      .innerJoin(userProfiles, eq(userProfiles.userId, competitionEntries.userId))
      .where(eq(competitionResults.competitionId, f.c.id)).orderBy(asc(competitionResults.rank));
    const awards = await db.select({ a: competitionAwards, e: competitionEntries, p: userProfiles }).from(competitionAwards)
      .innerJoin(competitionEntries, eq(competitionEntries.id, competitionAwards.entryId)).innerJoin(userProfiles, eq(userProfiles.userId, competitionAwards.userId))
      .where(and(eq(competitionAwards.competitionId, f.c.id), eq(competitionAwards.kind, "prize")));
    const consentedVideoIds = awards.filter((a) => a.e.publicConsent).map((a) => a.e.videoId);
    const vids = consentedVideoIds.length ? await hydrate(db, req.user, await videoSelect(db).where(and(inArray(videos.id, consentedVideoIds), publicEligibility(req.user, req.user?.country ?? null)))) : [];
    const [{ n: rewardsIssued } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(competitionAwards).where(and(eq(competitionAwards.competitionId, f.c.id), eq(competitionAwards.kind, "participant_reward")));
    const winners = awards.map(({ a, e, p }) => {
      const prize = f.prizes.find((x) => x.id === a.prizeId)!;
      const result = rows.find((r) => r.r.entryId === e.id);
      const consent = e.publicConsent;
      return {
        prize: publicPrize(prize), rank: prize.rank, score: result?.r.score ?? null,
        winner: consent ? { displayName: p.displayName, handle: p.handle, avatarUrl: p.avatarUrl } : null,
        video: consent ? vids.find((v) => v.id === e.videoId) ?? null : null,
        isYou: req.user?.id === a.userId,
      };
    }).sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99));
    return {
      finalized: true, finalizedAt: f.c.finalizedAt, method: rows[0]?.r.method ?? f.c.judgingMethod, rulesVersion: rows[0]?.r.rulesVersion ?? f.c.rulesVersion,
      rankedEntries: rows.length, winners, participantRewards: rewardsIssued, rewardCap: f.reward?.cap ?? null,
    };
  });

  // ───────────── Participant: enter, withdraw, my entries ─────────────

  app.post("/competitions/:id/entries", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["competitions"], params: idParam, body: enterCompetitionSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const f = await load(req.params.id);
    if (f.c.status !== "active") throw conflict(f.c.status === "scheduled" ? "This competition hasn't opened yet." : "Entries are closed.");
    const rules = rulesOf(f);
    const now = new Date();
    const entry = await db.transaction(async (tx) => {
      // Serialise entries per competition so per-person limits can't be raced.
      await tx.execute(sql`select id from ${competitions} where id = ${f.c.id} for update`);
      const who = await entrantFor(tx, user.id, f);
      const elig = evaluateEligibility(rules, who, now);
      if (!elig.eligible) throw forbidden(elig.reasons.map((r) => r.message).join(" "));
      const [row] = await videoSelect(tx as never).where(eq(videos.id, req.body.videoId)).limit(1);
      if (!row) throw notFound("Video");
      const productOk = !!req.body.productId && f.productIds.includes(req.body.productId);
      if (req.body.productId && !productOk) throw invalid("That product isn't part of this competition.");
      const problems = checkEntryVideo(rules.entryRules, {
        ownerMatches: row.v.ownerUserId === user.id, published: row.v.status === "published", public: row.v.visibility === "public",
        approved: row.v.moderationStatus === "approved", createdAt: row.v.createdAt, durationMs: row.media.durationMs, hashtags: row.v.hashtags,
      }, f.c.startAt!, productOk);
      if (problems.length) throw invalid(problems.map((p) => p.message).join(" "), problems.map((p) => ({ path: p.code, message: p.message })));
      const [dup] = await tx.select({ id: competitionEntries.id, status: competitionEntries.status }).from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.videoId, req.body.videoId))).limit(1);
      if (dup && dup.status !== "withdrawn") throw conflict("This video has already been entered.");
      if (dup) await tx.delete(competitionEntries).where(eq(competitionEntries.id, dup.id));
      const objective = f.c.judgingMethod === "objective";
      if (objective && !req.body.objective) throw invalid("Enter your result and describe your evidence.", [{ path: "objective.claimedValue", message: "Required" }]);
      const [created] = await tx.insert(competitionEntries).values({
        competitionId: f.c.id, userId: user.id, videoId: req.body.videoId, productId: req.body.productId ?? null,
        status: rules.entryRules.autoAccept ? "accepted" : "submitted", rulesVersion: f.c.rulesVersion,
        eligibilitySnapshot: elig.snapshot, publicConsent: req.body.publicConsent, submittedAt: now,
        ...(objective ? { claimedValue: String(req.body.objective!.claimedValue), evidenceNote: req.body.objective!.evidenceNote, objectiveStatus: "pending" } : {}),
      }).returning();
      return created!;
    });
    await audit(db, req, { action: "entry.submitted", targetType: "competition_entry", targetId: entry.id, businessId: f.c.businessId, metadata: { competitionId: f.c.id, rulesVersion: entry.rulesVersion } });
    return reply.status(201).send({ entry: { id: entry.id, status: entry.status, rulesVersion: entry.rulesVersion } });
  });

  app.post("/entries/:id/withdraw", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [e] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, req.params.id)).limit(1);
    if (!e || e.userId !== user.id) throw notFound("Entry");
    const f = await load(e.competitionId);
    if (f.c.status !== "active") throw conflict("Entries can only be withdrawn while the competition is open.");
    if (!canTransitionEntry(e.status as EntryStatus, "withdrawn")) throw conflict("This entry can't be withdrawn.");
    await db.update(competitionEntries).set({ status: "withdrawn", withdrawnAt: new Date() }).where(eq(competitionEntries.id, e.id));
    return { status: "withdrawn" };
  });

  /** One of my entries with its stats: views, likes, comments, saves, shares and visits by platform, and a daily trend. */
  /**
   * How a competition is doing, for the business that runs it: who took part, how the entries perform, where they
   * were shared and who came back from those shares. Team members only; counts come from real events.
   */
  app.get("/competitions/:id/stats", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    await manageAccess(req, f, null);
    const live = ["submitted", "under_review", "accepted"] as const;
    const rows = await db.select({
      id: competitionEntries.id, status: competitionEntries.status, submittedAt: competitionEntries.submittedAt, userId: competitionEntries.userId,
      videoId: videos.id, caption: videos.caption,
      views: videos.viewCount, likes: videos.likeCount, comments: videos.commentCount, shares: videos.shareCount, saves: videos.saveCount,
      handle: userProfiles.handle, displayName: userProfiles.displayName, avatarUrl: userProfiles.avatarUrl,
    }).from(competitionEntries)
      .innerJoin(videos, eq(videos.id, competitionEntries.videoId))
      .innerJoin(userProfiles, eq(userProfiles.userId, competitionEntries.userId))
      .where(eq(competitionEntries.competitionId, f.c.id));
    const counted = rows.filter((r) => (live as readonly string[]).includes(r.status));
    const videoIds = counted.map((r) => r.videoId);
    const none = ["00000000-0000-0000-0000-000000000000"];
    // Public vote and hybrid: the team sees valid vote counts (as in its entries list); the public doesn't until results.
    const voting = VOTE_METHODS.includes(f.c.judgingMethod as JudgingMethod);
    const entryIds = counted.length ? counted.map((r) => r.id) : none;
    const [daily, shares, visits, visitsByVideo, posters, voteRows] = await Promise.all([
      db.select({ day: videoMetricsDaily.day, views: sql<number>`sum(${videoMetricsDaily.views})::int`, likes: sql<number>`sum(${videoMetricsDaily.likes})::int`, shares: sql<number>`sum(${videoMetricsDaily.shares})::int` })
        .from(videoMetricsDaily).where(inArray(videoMetricsDaily.videoId, videoIds.length ? videoIds : none))
        .groupBy(videoMetricsDaily.day).orderBy(asc(videoMetricsDaily.day)).limit(120),
      db.select({ channel: shareEvents.channel, n: sql<number>`count(*)::int` }).from(shareEvents).where(inArray(shareEvents.videoId, videoIds.length ? videoIds : none)).groupBy(shareEvents.channel).orderBy(desc(sql`count(*)`)),
      db.select({ channel: shareVisits.channel, n: sql<number>`count(*)::int` }).from(shareVisits).where(inArray(shareVisits.videoId, videoIds.length ? videoIds : none)).groupBy(shareVisits.channel).orderBy(desc(sql`count(*)`)),
      db.select({ videoId: shareVisits.videoId, n: sql<number>`count(*)::int` }).from(shareVisits).where(inArray(shareVisits.videoId, videoIds.length ? videoIds : none)).groupBy(shareVisits.videoId),
      videoIds.length ? hydrate(db, req.user ?? null, await videoSelect(db).where(inArray(videos.id, videoIds))) : Promise.resolve([]),
      voting
        ? db.select({ entryId: competitionVotes.entryId, voterUserId: competitionVotes.voterUserId, status: competitionVotes.status, createdAt: competitionVotes.createdAt })
          .from(competitionVotes).where(and(eq(competitionVotes.competitionId, f.c.id), inArray(competitionVotes.entryId, entryIds)))
        : Promise.resolve([]),
    ]);
    const validVotes = voteRows.filter((v) => v.status === "valid");
    const votesOf = new Map<string, number>();
    const votesPerDay = new Map<string, number>();
    for (const v of validVotes) {
      votesOf.set(v.entryId, (votesOf.get(v.entryId) ?? 0) + 1);
      const d = v.createdAt.toISOString().slice(0, 10);
      votesPerDay.set(d, (votesPerDay.get(d) ?? 0) + 1);
    }
    // Entries per day, from submission times.
    const perDay = new Map<string, number>();
    for (const r of rows) { const d = r.submittedAt.toISOString().slice(0, 10); perDay.set(d, (perDay.get(d) ?? 0) + 1); }
    const sum = (k: "views" | "likes" | "comments" | "shares" | "saves") => counted.reduce((n, r) => n + r[k], 0);
    const visitsOf = new Map(visitsByVideo.map((v) => [v.videoId, v.n]));
    return {
      totals: {
        entries: rows.length, entrants: new Set(rows.map((r) => r.userId)).size,
        accepted: rows.filter((r) => r.status === "accepted").length, pending: rows.filter((r) => r.status === "submitted" || r.status === "under_review").length,
        rejected: rows.filter((r) => r.status === "rejected").length,
        views: sum("views"), likes: sum("likes"), comments: sum("comments"), shares: sum("shares"), saves: sum("saves"),
        visits: visits.reduce((n, v) => n + v.n, 0),
        votes: validVotes.length, voters: new Set(validVotes.map((v) => v.voterUserId)).size, voidedVotes: voteRows.length - validVotes.length,
      },
      voting,
      votesPerDay: [...votesPerDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
      entriesPerDay: [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
      daily,
      sharesByChannel: shares.map((s) => ({ channel: s.channel, count: s.n })),
      visitsByChannel: visits.map((s) => ({ channel: s.channel, count: s.n })),
      entries: counted
        .map((r) => ({
          entryId: r.id, status: r.status, submittedAt: r.submittedAt, videoId: r.videoId, caption: r.caption, posterUrl: posters.find((v) => v.id === r.videoId)?.posterUrl ?? null,
          entrant: { handle: r.handle, displayName: r.displayName, avatarUrl: r.avatarUrl },
          views: r.views, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves, visits: visitsOf.get(r.videoId) ?? 0,
          votes: votesOf.get(r.id) ?? 0,
        }))
        .sort((a, b) => (voting ? b.votes - a.votes : 0) || b.views - a.views || b.likes - a.likes),
    };
  });

  app.get("/me/entries/:id", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [row] = await db.select({ e: competitionEntries, c: competitions, b: businesses }).from(competitionEntries)
      .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId)).innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .where(and(eq(competitionEntries.id, req.params.id), eq(competitionEntries.userId, user.id))).limit(1);
    if (!row) throw notFound("Entry");
    const { e, c, b } = row;
    const since = new Date(Math.min(e.submittedAt.getTime(), Date.now()) - 86_400_000);
    const [[video], daily, shares, visits, [result]] = await Promise.all([
      hydrate(db, user, await videoSelect(db).where(eq(videos.id, e.videoId))),
      db.select({ day: videoMetricsDaily.day, views: videoMetricsDaily.views, likes: videoMetricsDaily.likes, comments: videoMetricsDaily.comments, shares: videoMetricsDaily.shares })
        .from(videoMetricsDaily).where(and(eq(videoMetricsDaily.videoId, e.videoId), gte(videoMetricsDaily.day, since.toISOString().slice(0, 10)))).orderBy(asc(videoMetricsDaily.day)).limit(90),
      db.select({ channel: shareEvents.channel, n: sql<number>`count(*)::int` }).from(shareEvents).where(eq(shareEvents.videoId, e.videoId)).groupBy(shareEvents.channel).orderBy(desc(sql`count(*)`)),
      db.select({ channel: shareVisits.channel, n: sql<number>`count(*)::int` }).from(shareVisits).where(eq(shareVisits.videoId, e.videoId)).groupBy(shareVisits.channel).orderBy(desc(sql`count(*)`)),
      db.select().from(competitionResults).where(eq(competitionResults.entryId, e.id)),
    ]);
    const voting = VOTE_METHODS.includes(c.judgingMethod as JudgingMethod);
    return {
      entry: { id: e.id, status: e.status, submittedAt: e.submittedAt, reviewedAt: e.reviewedAt, rejectionReason: e.rejectionReason, rank: result?.rank ?? null },
      competition: { id: c.id, title: c.title, status: c.status, endAt: c.endAt, resultsBy: c.resultsBy, finalizedAt: c.finalizedAt, judgingMethod: c.judgingMethod, voting, business: { name: b.name, slug: b.slug } },
      video: video ?? null,
      daily,
      sharesByChannel: shares.map((s) => ({ channel: s.channel, count: s.n })),
      visitsByChannel: visits.map((s) => ({ channel: s.channel, count: s.n })),
      // Vote counts stay secret until results, as the rules promise; only the final rank is shown afterwards.
      votesHidden: voting && c.status !== "finalized",
    };
  });

  app.get("/me/entries", { schema: { tags: ["competitions"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ e: competitionEntries, c: competitions, b: businesses }).from(competitionEntries)
      .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId)).innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .where(eq(competitionEntries.userId, user.id)).orderBy(desc(competitionEntries.submittedAt)).limit(100);
    const awards = rows.length ? await db.select().from(competitionAwards).where(and(eq(competitionAwards.userId, user.id), inArray(competitionAwards.entryId, rows.map((r) => r.e.id)))) : [];
    const prizeIds = awards.map((a) => a.prizeId).filter((x): x is string => !!x);
    const rewardIds = awards.map((a) => a.rewardId).filter((x): x is string => !!x);
    const [prizes, rewards, results] = await Promise.all([
      prizeIds.length ? db.select().from(competitionPrizes).where(inArray(competitionPrizes.id, prizeIds)) : Promise.resolve([]),
      rewardIds.length ? db.select().from(participantRewards).where(inArray(participantRewards.id, rewardIds)) : Promise.resolve([]),
      db.select().from(competitionResults).where(inArray(competitionResults.entryId, rows.length ? rows.map((r) => r.e.id) : ["00000000-0000-0000-0000-000000000000"])),
    ]);
    const vids = rows.length ? await hydrate(db, user, await videoSelect(db).where(inArray(videos.id, rows.map((r) => r.e.videoId)))) : [];
    const dqs = rows.length ? await db.select().from(competitionDisqualifications).where(inArray(competitionDisqualifications.entryId, rows.map((r) => r.e.id))) : [];
    return {
      data: rows.map(({ e, c, b }) => ({
        disqualification: ((d) => d ? { id: d.id, rule: d.rule, reason: d.reason, createdAt: d.createdAt, appealedAt: d.appealedAt, appealCaseId: d.appealCaseId, decision: d.decision, decisionNote: d.decisionNote } : null)(dqs.find((d) => d.entryId === e.id)),
        objective: e.objectiveStatus ? { claimedValue: e.claimedValue, status: e.objectiveStatus, verifiedValue: e.verifiedValue, note: e.verificationNote } : null,
        id: e.id, status: e.status, submittedAt: e.submittedAt, rejectionReason: e.rejectionReason, publicConsent: e.publicConsent,
        competition: { id: c.id, title: c.title, status: c.status, endAt: c.endAt, resultsBy: c.resultsBy, currency: c.currency, business: { name: b.name, slug: b.slug } },
        rank: results.find((r) => r.entryId === e.id)?.rank ?? null,
        awards: awards.filter((a) => a.entryId === e.id).map((a) => ({
          kind: a.kind, status: a.status,
          prize: a.prizeId ? publicPrize(prizes.find((p) => p.id === a.prizeId)!) : null,
          reward: a.rewardId ? publicReward(rewards.find((r) => r.id === a.rewardId)!) : null,
        })),
        video: vids.find((v) => v.id === e.videoId) ?? null,
      })),
    };
  });

};

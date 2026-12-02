/**
 * Expansion X4 — expanded competition formats: public voting (verified voters, caps, staff review),
 * invited expert panels with conflict declarations, objective challenges (sponsor-verified evidence),
 * and disqualification with an appeal reviewed by VYBE through the Support Center.
 */
import {
  businessMembers, competitionDisqualifications, competitionEntries, competitionJudges, competitionVotes, competitions, userProfiles, users,
} from "@vybe/db";
import {
  conflictDeclarationSchema, decideAppealSchema, disqualificationAppealSchema, disqualifySchema, DQ_APPEAL_WINDOW_DAYS, judgeInviteSchema,
  judgingConfigSchema, RUBRIC_METHODS, verifyObjectiveSchema, VOTE_METHODS, VOTE_REVIEW, voterCheck, type JudgingMethod,
} from "@vybe/domain";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { requireFlag } from "../../lib/flags";
import { notify } from "../../lib/notify";
import { requireBusinessAccess, requirePersonalAccount, requireUser } from "../../lib/session";
import { openPlatformCase, resolvePlatformCase } from "../../lib/support-cases";
import { requireStaff } from "../admin";
import type { ModulePlugin } from "../types";
import { loadFull, syncClock, voteTally, type FullCompetition } from "./service";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export const competitionFormatRoutes: ModulePlugin = async (app, { db }) => {
  async function load(id: string) {
    const f = await loadFull(db, id);
    if (!f) throw notFound("Competition");
    const synced = await syncClock(db, f.c);
    if (synced.status !== f.c.status) f.c = synced;
    return f;
  }
  const cfgOf = (f: FullCompetition) => judgingConfigSchema.parse(f.c.judgingConfig ?? {});
  async function isTeam(businessId: string, userId: string) {
    const [m] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, userId), eq(businessMembers.status, "active")));
    return !!m;
  }
  async function entryWithCompetition(id: string) {
    const [e] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, id)).limit(1);
    if (!e) throw notFound("Entry");
    return { e, f: await load(e.competitionId) };
  }

  // ───────────── Public voting ─────────────

  /** The viewer's voting state: whether they can vote, today's remaining votes, and which entries they voted for. Counts stay hidden until results. */
  app.get("/competitions/:id/vote-state", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    if (!VOTE_METHODS.includes(f.c.judgingMethod as JudgingMethod)) return { voting: false };
    const cfg = cfgOf(f);
    const base = { voting: true, open: f.c.status === "active", rules: cfg.voting, countsHidden: f.c.status !== "finalized" };
    if (!req.user) return { ...base, signedIn: false, votedEntryIds: [], votesLeftToday: null, eligibility: null };
    const now = new Date();
    const [mine, [u]] = await Promise.all([
      db.select({ entryId: competitionVotes.entryId, at: competitionVotes.createdAt }).from(competitionVotes).where(and(eq(competitionVotes.competitionId, f.c.id), eq(competitionVotes.voterUserId, req.user.id))),
      db.select().from(users).where(eq(users.id, req.user.id)),
    ]);
    const today = mine.filter((v) => v.at >= startOfUtcDay(now)).length;
    const check = voterCheck({ emailVerified: !!u!.emailVerifiedAt, accountCreatedAt: u!.createdAt, isEntrant: false, isSponsorTeam: await isTeam(f.c.businessId, u!.id), alreadyVoted: false, votesToday: today, status: u!.status }, cfg.voting, now);
    return { ...base, signedIn: true, votedEntryIds: mine.map((v) => v.entryId), votesLeftToday: Math.max(0, cfg.voting.dailyCap - today), eligibility: check.ok ? null : check.message };
  });

  app.post("/competitions/:id/votes", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["competitions"], params: idParam, body: z.object({ entryId: z.string().uuid() }) } }, async (req, reply) => {
    const user = requirePersonalAccount(req, "vote in competitions");
    await requireFlag(db, "competition_formats", req.user);
    const f = await load(req.params.id);
    if (!VOTE_METHODS.includes(f.c.judgingMethod as JudgingMethod)) throw conflict("This competition doesn't use public voting.");
    if (f.c.status !== "active") throw conflict("Voting is closed.");
    const cfg = cfgOf(f);
    const now = new Date();
    const sponsorTeam = await isTeam(f.c.businessId, user.id);
    const vote = await db.transaction(async (tx) => {
      // One voter at a time per competition, so the daily cap can't be raced.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`vote:${f.c.id}:${user.id}`}))`);
      const [e] = await tx.select().from(competitionEntries).where(and(eq(competitionEntries.id, req.body.entryId), eq(competitionEntries.competitionId, f.c.id))).limit(1);
      if (!e || e.status !== "accepted") throw notFound("Entry");
      const [u] = await tx.select().from(users).where(eq(users.id, user.id));
      const [{ n: today } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(competitionVotes)
        .where(and(eq(competitionVotes.competitionId, f.c.id), eq(competitionVotes.voterUserId, user.id), gte(competitionVotes.createdAt, startOfUtcDay(now))));
      const [dup] = await tx.select({ id: competitionVotes.id }).from(competitionVotes).where(and(eq(competitionVotes.entryId, e.id), eq(competitionVotes.voterUserId, user.id)));
      const check = voterCheck({
        emailVerified: !!u!.emailVerifiedAt, accountCreatedAt: u!.createdAt, isEntrant: e.userId === user.id, isSponsorTeam: sponsorTeam,
        alreadyVoted: !!dup, votesToday: today, status: u!.status,
      }, cfg.voting, now);
      if (!check.ok) throw check.code === "vote.duplicate" || check.code === "vote.daily_cap" ? conflict(check.message) : forbidden(check.message);
      const [v] = await tx.insert(competitionVotes).values({ competitionId: f.c.id, entryId: e.id, voterUserId: user.id, createdAt: now }).onConflictDoNothing().returning();
      if (!v) throw conflict("You've already voted for this entry.");
      return { v, left: cfg.voting.dailyCap - today - 1 };
    });
    return reply.status(201).send({ voted: true, votesLeftToday: vote.left });
  });

  /** Vote totals and integrity flags, for the sponsor's team and VYBE staff. */
  app.get("/competitions/:id/votes/summary", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    const staff = req.user?.platformRole === "moderator" || req.user?.platformRole === "admin";
    if (!staff) await requireBusinessAccess(db, req, f.c.businessId);
    const tally = await voteTally(db, f.c.id);
    const voided = await db.select({ entryId: competitionVotes.entryId, n: sql<number>`count(*)::int` }).from(competitionVotes)
      .where(and(eq(competitionVotes.competitionId, f.c.id), eq(competitionVotes.status, "voided"))).groupBy(competitionVotes.entryId);
    return {
      entries: [...tally.counts.entries()].map(([entryId, votes]) => ({ entryId, votes, voided: voided.find((v) => v.entryId === entryId)?.n ?? 0, flags: tally.flagged.find((x) => x.entryId === entryId)?.reasons ?? [] })),
      flagged: tally.flagged.length, thresholds: VOTE_REVIEW,
      review: f.c.votesReviewedAt ? { at: f.c.votesReviewedAt, note: f.c.votesReviewNote } : null,
    };
  });

  /** Staff: void an entry's votes from new accounts (or all of them), with a recorded reason. */
  app.post("/competitions/:id/votes/void", { schema: { tags: ["competitions"], params: idParam, body: z.object({ entryId: z.string().uuid(), scope: z.enum(["new_accounts", "all"]), reason: z.string().trim().min(10).max(500) }) } }, async (req) => {
    const staff = requireStaff(req);
    const f = await load(req.params.id);
    if (f.c.status === "finalized" || f.c.status === "archived") throw conflict("Results are final.");
    const cutoff = new Date(Date.now() - VOTE_REVIEW.newAccountDays * DAY);
    const target = await db.select({ id: competitionVotes.id }).from(competitionVotes).innerJoin(users, eq(users.id, competitionVotes.voterUserId))
      .where(and(eq(competitionVotes.entryId, req.body.entryId), eq(competitionVotes.competitionId, f.c.id), eq(competitionVotes.status, "valid"),
        req.body.scope === "new_accounts" ? gte(users.createdAt, cutoff) : undefined));
    if (target.length) await db.update(competitionVotes).set({ status: "voided", voidReason: req.body.reason, voidedBy: staff.id }).where(inArray(competitionVotes.id, target.map((t) => t.id)));
    await audit(db, req, { action: "competition.votes_voided", targetType: "competition_entry", targetId: req.body.entryId, businessId: f.c.businessId, metadata: { count: target.length, scope: req.body.scope, reason: req.body.reason } });
    return { voided: target.length };
  });

  /** Staff: record that flagged voting was reviewed, which allows results to be finalised. */
  app.post("/competitions/:id/votes/review", { schema: { tags: ["competitions"], params: idParam, body: z.object({ note: z.string().trim().min(10, "Summarise what you checked").max(1000) }) } }, async (req) => {
    const staff = requireStaff(req);
    const f = await load(req.params.id);
    if (!VOTE_METHODS.includes(f.c.judgingMethod as JudgingMethod)) throw conflict("This competition doesn't use public voting.");
    if (f.c.status === "active") throw conflict("Review votes after voting closes.");
    await db.update(competitions).set({ votesReviewedAt: new Date(), votesReviewedBy: staff.id, votesReviewNote: req.body.note }).where(eq(competitions.id, f.c.id));
    await audit(db, req, { action: "competition.votes_reviewed", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { note: req.body.note } });
    return { reviewed: true };
  });

  /** Staff queue: closed vote-based competitions with flagged voting that hasn't been reviewed. */
  app.get("/admin/vote-reviews", { schema: { tags: ["admin"] } }, async (req) => {
    requireStaff(req);
    const rows = await db.select().from(competitions).where(and(inArray(competitions.judgingMethod, [...VOTE_METHODS]), inArray(competitions.status, ["submission_closed", "judging"]), sql`${competitions.votesReviewedAt} is null`)).orderBy(asc(competitions.endAt)).limit(50);
    const out = [];
    for (const c of rows) {
      const tally = await voteTally(db, c.id);
      if (tally.flagged.length) out.push({ id: c.id, title: c.title, status: c.status, flagged: tally.flagged.length, votes: [...tally.counts.values()].reduce((a, b) => a + b, 0) });
    }
    return { data: out };
  });

  // ───────────── Expert panel ─────────────

  app.get("/competitions/:id/judges", { schema: { tags: ["competitions"], params: idParam } }, async (req) => {
    const f = await load(req.params.id);
    await requireBusinessAccess(db, req, f.c.businessId);
    const rows = await db.select({ j: competitionJudges, p: userProfiles }).from(competitionJudges).innerJoin(userProfiles, eq(userProfiles.userId, competitionJudges.userId))
      .where(eq(competitionJudges.competitionId, f.c.id)).orderBy(asc(competitionJudges.createdAt));
    return {
      panelOnly: cfgOf(f).panelOnly,
      data: rows.map(({ j, p }) => ({
        userId: j.userId, handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl, status: j.status,
        conflicts: j.declaredAt ? { hasConflict: j.hasConflict, entries: j.conflictEntryIds.length, note: j.conflictNote, declaredAt: j.declaredAt } : null,
      })),
    };
  });

  app.post("/competitions/:id/judges", { schema: { tags: ["competitions"], params: idParam, body: judgeInviteSchema } }, async (req, reply) => {
    await requireFlag(db, "competition_formats", req.user);
    const f = await load(req.params.id);
    await requireBusinessAccess(db, req, f.c.businessId, "campaigns.manage");
    if (!RUBRIC_METHODS.includes(f.c.judgingMethod as JudgingMethod)) throw conflict("Expert judges score rubric-judged competitions (jury or jury + public vote).");
    if (["finalized", "archived", "cancelled"].includes(f.c.status)) throw conflict("Judging has finished.");
    const [p] = await db.select().from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${req.body.handle.replace(/^@/, "").toLowerCase()}`);
    if (!p) throw notFound("Person");
    const [entered] = await db.select({ id: competitionEntries.id }).from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.userId, p.userId))).limit(1);
    if (entered) throw conflict("This person has entered the competition, so they can't judge it.");
    const [row] = await db.insert(competitionJudges).values({ competitionId: f.c.id, userId: p.userId, invitedBy: req.user!.id })
      .onConflictDoUpdate({ target: [competitionJudges.competitionId, competitionJudges.userId], set: { status: sql`case when ${competitionJudges.status} in ('removed','declined') then 'invited' else ${competitionJudges.status} end` } }).returning();
    await audit(db, req, { action: "competition.judge_invited", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { userId: p.userId } });
    await notify(db, [p.userId], { type: "business.judge_invite", title: `You're invited to judge ${f.c.title}`, body: "Review the rubric, declare any conflicts of interest, then score entries.", link: "/me/judging", dedupeKey: `judge:${f.c.id}:${p.userId}:${row!.updatedAt.getTime()}` });
    return reply.status(201).send({ status: row!.status });
  });

  app.delete("/competitions/:id/judges/:userId", { schema: { tags: ["competitions"], params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }) } }, async (req) => {
    const f = await load(req.params.id);
    await requireBusinessAccess(db, req, f.c.businessId, "campaigns.manage");
    if (f.c.status === "finalized") throw conflict("Results are final.");
    await db.update(competitionJudges).set({ status: "removed" }).where(and(eq(competitionJudges.competitionId, f.c.id), eq(competitionJudges.userId, req.params.userId)));
    await audit(db, req, { action: "competition.judge_removed", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { userId: req.params.userId } });
    return { status: "removed" };
  });

  /** The signed-in person's judging invitations and panels. */
  app.get("/me/judging", { schema: { tags: ["competitions"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ j: competitionJudges, c: competitions }).from(competitionJudges).innerJoin(competitions, eq(competitions.id, competitionJudges.competitionId))
      .where(and(eq(competitionJudges.userId, user.id), inArray(competitionJudges.status, ["invited", "active"]))).orderBy(desc(competitionJudges.createdAt));
    return {
      data: rows.map(({ j, c }) => ({
        competition: { id: c.id, title: c.title, status: c.status, judgingMethod: c.judgingMethod, rubric: c.rubric, endAt: c.endAt, resultsBy: c.resultsBy },
        status: j.status, conflictsDeclared: !!j.declaredAt, hasConflict: j.hasConflict, conflictEntryIds: j.conflictEntryIds, conflictNote: j.conflictNote,
      })),
    };
  });

  app.post("/competitions/:id/judging/:decision", { schema: { tags: ["competitions"], params: z.object({ id: z.string().uuid(), decision: z.enum(["accept", "decline"]) }) } }, async (req) => {
    const user = requireUser(req);
    const [j] = await db.select().from(competitionJudges).where(and(eq(competitionJudges.competitionId, req.params.id), eq(competitionJudges.userId, user.id)));
    if (!j || !["invited", "active"].includes(j.status)) throw notFound("Invitation");
    const to = req.params.decision === "accept" ? "active" : "declined";
    await db.update(competitionJudges).set({ status: to }).where(and(eq(competitionJudges.competitionId, req.params.id), eq(competitionJudges.userId, user.id)));
    return { status: to };
  });

  /** A judge's conflict-of-interest declaration (required before scoring). Entries they're conflicted on are excluded from their scoring. */
  app.put("/competitions/:id/judging/conflicts", { schema: { tags: ["competitions"], params: idParam, body: conflictDeclarationSchema } }, async (req) => {
    const user = requireUser(req);
    const f = await load(req.params.id);
    const [j] = await db.select().from(competitionJudges).where(and(eq(competitionJudges.competitionId, f.c.id), eq(competitionJudges.userId, user.id), eq(competitionJudges.status, "active")));
    if (!j) throw notFound("Panel");
    const ids = req.body.hasConflict ? req.body.entryIds : [];
    if (ids.length) {
      const valid = await db.select({ id: competitionEntries.id }).from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), inArray(competitionEntries.id, ids)));
      if (valid.length !== new Set(ids).size) throw invalid("Choose entries from this competition.");
    }
    await db.update(competitionJudges).set({ hasConflict: req.body.hasConflict, conflictEntryIds: [...new Set(ids)], conflictNote: req.body.note || null, declaredAt: new Date() })
      .where(and(eq(competitionJudges.competitionId, f.c.id), eq(competitionJudges.userId, user.id)));
    await audit(db, req, { action: "competition.conflicts_declared", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { hasConflict: req.body.hasConflict, entries: ids.length } });
    return { declared: true, conflicted: ids.length };
  });

  // ───────────── Objective challenges ─────────────

  app.put("/entries/:id/objective", { schema: { tags: ["competitions"], params: idParam, body: verifyObjectiveSchema } }, async (req) => {
    const { e, f } = await entryWithCompetition(req.params.id);
    await requireBusinessAccess(db, req, f.c.businessId, "competitions.judge");
    if (f.c.judgingMethod !== "objective") throw conflict("This isn't an objective challenge.");
    if (!["active", "submission_closed", "judging"].includes(f.c.status)) throw conflict("Results are final.");
    if (e.status !== "accepted") throw conflict("Accept the entry before verifying its result.");
    const verified = req.body.decision === "verify";
    await db.update(competitionEntries).set({
      objectiveStatus: verified ? "verified" : "rejected", verifiedValue: verified ? String(req.body.value) : null, verificationNote: req.body.note || null,
      verifiedBy: req.user!.id, verifiedAt: new Date(),
    }).where(eq(competitionEntries.id, e.id));
    await audit(db, req, { action: `entry.objective_${verified ? "verified" : "rejected"}`, targetType: "competition_entry", targetId: e.id, businessId: f.c.businessId, metadata: { claimed: e.claimedValue, value: req.body.value ?? null, note: req.body.note } });
    await notify(db, [e.userId], {
      type: "entry.objective", title: verified ? `Your result in ${f.c.title} was verified` : `Your evidence for ${f.c.title} wasn't accepted`,
      body: verified ? `Verified value: ${req.body.value}` : `Reason: ${req.body.note}`, link: "/me/entries", dedupeKey: `objective:${e.id}:${Date.now()}`,
    });
    return { status: verified ? "verified" : "rejected" };
  });

  // ───────────── Disqualification & appeals ─────────────

  app.post("/entries/:id/disqualify", { schema: { tags: ["competitions"], params: idParam, body: disqualifySchema } }, async (req, reply) => {
    await requireFlag(db, "competition_formats", req.user);
    const { e, f } = await entryWithCompetition(req.params.id);
    await requireBusinessAccess(db, req, f.c.businessId, "campaigns.manage");
    if (!["active", "submission_closed", "judging"].includes(f.c.status)) throw conflict("Entries can't be disqualified after results are final.");
    if (!["submitted", "under_review", "accepted"].includes(e.status)) throw conflict("Only live entries can be disqualified.");
    const dq = await db.transaction(async (tx) => {
      const [row] = await tx.insert(competitionDisqualifications).values({ competitionId: f.c.id, entryId: e.id, rule: req.body.rule, reason: req.body.reason, byUserId: req.user!.id }).onConflictDoNothing().returning();
      if (!row) throw conflict("This entry has already been disqualified.");
      await tx.update(competitionEntries).set({ status: "rejected", rejectionReason: `Disqualified (${req.body.rule}): ${req.body.reason}`, reviewedBy: req.user!.id, reviewedAt: new Date() }).where(eq(competitionEntries.id, e.id));
      return row;
    });
    await audit(db, req, { action: "entry.disqualified", targetType: "competition_entry", targetId: e.id, businessId: f.c.businessId, metadata: { rule: req.body.rule, from: e.status } });
    await notify(db, [e.userId], {
      type: "entry.disqualified", title: `Your entry to ${f.c.title} was disqualified`, body: `${req.body.rule}: ${req.body.reason} You can appeal within ${DQ_APPEAL_WINDOW_DAYS} days.`,
      link: "/me/entries", dedupeKey: `dq:${dq.id}`,
    });
    return reply.status(201).send({ id: dq.id });
  });

  /** The entrant appeals. VYBE (not the business) reviews it as a Support Center case. */
  app.post("/disqualifications/:id/appeal", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } }, schema: { tags: ["competitions"], params: idParam, body: disqualificationAppealSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const [d] = await db.select({ d: competitionDisqualifications, e: competitionEntries, c: competitions }).from(competitionDisqualifications)
      .innerJoin(competitionEntries, eq(competitionEntries.id, competitionDisqualifications.entryId)).innerJoin(competitions, eq(competitions.id, competitionDisqualifications.competitionId))
      .where(eq(competitionDisqualifications.id, req.params.id));
    if (!d || d.e.userId !== user.id) throw notFound("Disqualification");
    if (d.d.appealedAt) throw conflict("You've already appealed this decision.");
    if (["finalized", "archived"].includes(d.c.status)) throw conflict("Results are final. Contact support if you believe there was a serious error.");
    if (Date.now() - d.d.createdAt.getTime() > DQ_APPEAL_WINDOW_DAYS * DAY) throw conflict(`Appeals must be made within ${DQ_APPEAL_WINDOW_DAYS} days.`);
    const out = await db.transaction(async (tx) => {
      const c = await openPlatformCase(tx, {
        openedBy: user.id, category: "competition", subject: `Disqualification appeal: ${d.c.title}`, body: `Rule cited: ${d.d.rule}\nBusiness's reason: ${d.d.reason}\n\nMy appeal: ${req.body.statement}`,
        link: { type: "competition", id: d.c.id }, businessId: d.c.businessId,
      });
      const [u] = await tx.update(competitionDisqualifications).set({ appealStatement: req.body.statement, appealedAt: new Date(), appealCaseId: c.id })
        .where(and(eq(competitionDisqualifications.id, d.d.id), sql`${competitionDisqualifications.appealedAt} is null`)).returning();
      if (!u) throw conflict("You've already appealed this decision.");
      return c;
    });
    return reply.status(201).send({ caseId: out.id, reference: out.reference });
  });

  /** Staff: the appeal queue. */
  app.get("/admin/disqualification-appeals", { schema: { tags: ["admin"] } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ d: competitionDisqualifications, c: competitions, p: userProfiles }).from(competitionDisqualifications)
      .innerJoin(competitions, eq(competitions.id, competitionDisqualifications.competitionId))
      .innerJoin(competitionEntries, eq(competitionEntries.id, competitionDisqualifications.entryId))
      .innerJoin(userProfiles, eq(userProfiles.userId, competitionEntries.userId))
      .where(and(sql`${competitionDisqualifications.appealedAt} is not null`, sql`${competitionDisqualifications.decision} is null`)).orderBy(asc(competitionDisqualifications.appealedAt));
    return { data: rows.map(({ d, c, p }) => ({ id: d.id, competition: { id: c.id, title: c.title }, entrant: p.handle, rule: d.rule, reason: d.reason, statement: d.appealStatement, appealedAt: d.appealedAt, caseId: d.appealCaseId })) };
  });

  app.post("/disqualifications/:id/decide", { schema: { tags: ["competitions"], params: idParam, body: decideAppealSchema } }, async (req) => {
    const staff = requireStaff(req);
    const [d] = await db.select().from(competitionDisqualifications).where(eq(competitionDisqualifications.id, req.params.id));
    if (!d) throw notFound("Disqualification");
    if (!d.appealedAt) throw conflict("This decision hasn't been appealed.");
    if (d.decision) throw conflict("This appeal has already been decided.");
    const f = await load(d.competitionId);
    if (["finalized", "archived"].includes(f.c.status)) throw conflict("Results are final.");
    const [e] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, d.entryId));
    await db.transaction(async (tx) => {
      await tx.update(competitionDisqualifications).set({ decision: req.body.decision, decisionNote: req.body.note, decidedBy: staff.id, decidedAt: new Date() }).where(eq(competitionDisqualifications.id, d.id));
      if (req.body.decision === "reinstated") {
        await tx.update(competitionEntries).set({ status: "accepted", rejectionReason: null }).where(eq(competitionEntries.id, d.entryId));
      }
      if (d.appealCaseId) await resolvePlatformCase(tx, d.appealCaseId, staff.id, req.body.decision === "reinstated" ? `Appeal upheld: your entry is reinstated. ${req.body.note}` : `Disqualification upheld. ${req.body.note}`);
    });
    await audit(db, req, { action: `entry.appeal_${req.body.decision}`, targetType: "competition_entry", targetId: d.entryId, businessId: f.c.businessId, metadata: { note: req.body.note } });
    await notify(db, [e!.userId], {
      type: "entry.appeal", title: req.body.decision === "reinstated" ? `Your entry to ${f.c.title} is back in` : `Your appeal for ${f.c.title} was not upheld`,
      body: req.body.note, link: "/me/entries", dedupeKey: `appeal:${d.id}`,
    });
    const team = await db.select({ userId: businessMembers.userId }).from(businessMembers).where(and(eq(businessMembers.businessId, f.c.businessId), eq(businessMembers.status, "active")));
    await notify(db, team.map((t) => t.userId), { type: "business.appeal_decided", title: `Disqualification appeal decided: ${f.c.title}`, body: req.body.decision === "reinstated" ? "VYBE reinstated the entry." : "VYBE upheld your decision.", link: `/studio/${f.c.businessId}/competitions/${f.c.id}?tab=entries`, dedupeKey: `appeal-biz:${d.id}` });
    return { decision: req.body.decision };
  });

};

import {
  businesses, carrierEvents, competitionPrizes, competitions, fulfillmentCases, fulfillmentEvents, mediaAssets, participantRewards,
  regions, rewardLiabilityLedger, userProfiles, winnerPublications, businessFulfillmentMetrics, type FulfillmentCase,
} from "@vybe/db";
import {
  canStillDispute, carrierWebhookSchema, claimSchema, deliveryDue, disputeSchema, evaluateEligibility, getCountry, issueCodeSchema,
  markDeliveredSchema, publicationSettingsSchema, publicLabel, reliability, shipSchema, type EvidenceLevel, type FulfillmentStatus,
} from "@vybe/domain";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { mediaUrl } from "../../lib/media-url";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../../lib/session";
import { entrantFor, loadFull, rulesOf } from "../competitions/service";
import type { ModulePlugin } from "../types";
import { fulfillmentTeam, notify, readPrivate, staffUsers, transition, writePrivate, applyEscalation } from "./service";

const idParam = z.object({ id: z.string().uuid() });

/** HMAC-SHA256 (hex) over the raw request body, sent in the X-Vybe-Signature header. */
export function signCarrierPayload(secret: string, rawBody: string) {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export const fulfillmentRoutes: ModulePlugin = async (app, { db, config }) => {
  async function loadCase(id: string) {
    const [c] = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.id, id)).limit(1);
    if (!c) throw notFound("Prize");
    return c;
  }
  async function asWinner(req: AnyRequest, id: string) {
    const user = requireUser(req);
    const c = await loadCase(id);
    if (c.winnerUserId !== user.id) throw notFound("Prize");
    return { c, user };
  }
  async function asSponsor(req: AnyRequest, id: string) {
    const c = await loadCase(id);
    const access = await requireBusinessAccess(db, req, c.businessId, "fulfillment.manage");
    return { c, access };
  }

  /** Enrich cases with prize/reward/competition context. */
  async function describe(cases: FulfillmentCase[], opts: { includeEvents?: boolean } = {}) {
    if (!cases.length) return [];
    const [prizes, rewards, comps, bizs, events, winners] = await Promise.all([
      db.select().from(competitionPrizes).where(inArray(competitionPrizes.id, cases.map((c) => c.prizeId).filter((x): x is string => !!x).concat(["00000000-0000-0000-0000-000000000000"]))),
      db.select().from(participantRewards).where(inArray(participantRewards.id, cases.map((c) => c.rewardId).filter((x): x is string => !!x).concat(["00000000-0000-0000-0000-000000000000"]))),
      db.select().from(competitions).where(inArray(competitions.id, [...new Set(cases.map((c) => c.competitionId))])),
      db.select().from(businesses).where(inArray(businesses.id, [...new Set(cases.map((c) => c.businessId))])),
      opts.includeEvents ? db.select().from(fulfillmentEvents).where(inArray(fulfillmentEvents.caseId, cases.map((c) => c.id))).orderBy(asc(fulfillmentEvents.createdAt)) : Promise.resolve([]),
      db.select({ id: userProfiles.userId, displayName: userProfiles.displayName, handle: userProfiles.handle }).from(userProfiles).where(inArray(userProfiles.userId, [...new Set(cases.map((c) => c.winnerUserId))])),
    ]);
    const now = new Date();
    return cases.map((c) => {
      const prize = prizes.find((p) => p.id === c.prizeId);
      const reward = rewards.find((r) => r.id === c.rewardId);
      const comp = comps.find((x) => x.id === c.competitionId)!;
      const biz = bizs.find((b) => b.id === c.businessId)!;
      return {
        id: c.id, kind: c.kind, method: c.method, status: c.status, evidenceLevel: c.evidenceLevel,
        label: publicLabel(c.status as FulfillmentStatus, c.evidenceLevel as EvidenceLevel | null, c.method),
        claimDeadline: c.claimDeadline, claimedAt: c.claimedAt, dueAt: c.dueAt, shippedAt: c.shippedAt, deliveredAt: c.deliveredAt, closedAt: c.closedAt, expiredAt: c.expiredAt,
        overdue: !!c.overdueSince, carrier: c.carrier, trackingNumber: c.trackingNumber,
        dispute: c.disputeReason ? { reason: c.disputeReason, details: c.disputeDetails, openedAt: c.disputeOpenedAt, resolution: c.disputeResolution, resolvedAt: c.resolvedAt } : null,
        canDispute: canStillDispute({ status: c.status as FulfillmentStatus, closedAt: c.closedAt }, now) && !["claim_pending", "expired", "cancelled", "disputed"].includes(c.status),
        prize: prize ? { id: prize.id, title: prize.title, description: prize.description, rank: prize.rank, awardName: prize.awardName, kind: prize.kind, prizeType: prize.prizeType, valueMinor: prize.valueMinor, shipsTo: prize.shipsTo, deliveryDays: prize.deliveryDays, restrictions: prize.restrictions } : null,
        reward: reward ? { id: reward.id, title: reward.title, description: reward.description, unitValueMinor: reward.unitValueMinor, redeemWithinDays: reward.redeemWithinDays, terms: reward.terms } : null,
        competition: { id: comp.id, title: comp.title, currency: comp.currency, countries: (comp.eligibility as { countries: string[] }).countries, rulesVersion: comp.rulesVersion, rulesUrl: `/c/${comp.id}#rules` },
        business: { id: biz.id, name: biz.name, slug: biz.slug, logoUrl: biz.logoUrl, contactEmail: biz.contactEmail, websiteUrl: biz.websiteUrl, verified: biz.verificationStatus === "verified" },
        winner: winners.find((w) => w.id === c.winnerUserId) ?? null,
        events: events.filter((e) => e.caseId === c.id).map((e) => ({ type: e.type, actorType: e.actorType, toStatus: e.toStatus, at: e.createdAt, metadata: e.safeMetadata, evidenceUrl: e.evidenceAssetId ? mediaUrl(e.evidenceAssetId) : null })),
      };
    });
  }

  async function requireOwnEvidence(assetId: string, businessId: string | null, userId: string) {
    const [a] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, assetId)).limit(1);
    if (!a || a.kind !== "image" || a.status !== "ready") throw invalid("Attach a finished image upload as evidence.");
    // Sponsor evidence: a business upload, or the acting member's own upload (support agents may lack content.publish).
    const ok = businessId ? a.businessId === businessId || (a.ownerUserId === userId && !a.businessId) : a.ownerUserId === userId && !a.businessId;
    if (!ok) throw invalid("That evidence image isn't yours to attach.");
  }

  // ───────────── Winner ─────────────

  app.get("/me/rewards", { schema: { tags: ["fulfillment"] } }, async (req) => {
    const user = requireUser(req);
    const cases = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.winnerUserId, user.id)).orderBy(desc(fulfillmentCases.createdAt));
    const described = await describe(cases, { includeEvents: true });
    const pubs = cases.length ? await db.select().from(winnerPublications).where(inArray(winnerPublications.caseId, cases.map((c) => c.id))) : [];
    const out = [];
    for (const d of described) {
      const priv = await readPrivate(db, d.id);
      const pub = pubs.find((p) => p.caseId === d.id);
      out.push({
        ...d,
        mine: priv ? { shipping: priv.shipping ?? null, deliveryEmail: priv.deliveryEmail ?? null, code: d.status === "delivered" || d.status === "closed" ? priv.code ?? null : null, codeInstructions: priv.codeInstructions ?? null } : null,
        publication: pub ? { id: pub.id, consent: pub.consent, locationLevel: pub.locationLevel, regionId: pub.regionId, mediaPermission: pub.mediaPermission } : null,
      });
    }
    return { data: out, account: { email: user.email, country: user.country } };
  });

  app.post("/fulfillment/:id/claim", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["fulfillment"], params: idParam, body: claimSchema } }, async (req) => {
    const { c, user } = await asWinner(req, req.params.id);
    if (c.status !== "claim_pending") throw conflict("This prize has already been claimed or is no longer claimable.");
    const now = new Date();
    if (now > c.claimDeadline) throw conflict("The claim window has closed.");
    // Eligibility is re-checked before the prize is released.
    const f = (await loadFull(db, c.competitionId))!;
    const elig = evaluateEligibility({ eligibility: rulesOf(f).eligibility, entryRules: { maxEntriesPerPerson: Number.MAX_SAFE_INTEGER } }, await entrantFor(db, user.id, f), now);
    if (!elig.eligible) throw forbidden(`You no longer meet the competition rules: ${elig.reasons.map((r) => r.message).join(" ")}`);
    const body = req.body;
    const priv: Record<string, unknown> = {};
    if (c.method === "shipping") {
      if (!body.shipping) throw invalid("Enter a delivery address.", [{ path: "shipping", message: "Required" }]);
      const prize = f.prizes.find((p) => p.id === c.prizeId);
      const allowed = prize?.shipsTo ?? rulesOf(f).eligibility.countries;
      if (!allowed.includes(body.shipping.country)) throw invalid(`This prize ships to ${allowed.map((x) => getCountry(x)?.name ?? x).join(", ")} only.`, [{ path: "shipping.country", message: "Not a shipping destination" }]);
      priv.shipping = body.shipping;
    }
    if (c.method === "digital_code" || c.method === "email_voucher") priv.deliveryEmail = body.deliveryEmail ?? user.email;
    if (body.note) priv.note = body.note;
    // Cash prizes: VYBE has no payout provider yet, so the sponsor pays the winner directly. The claim records that the winner wants it.
    const updated = await db.transaction(async (tx) => {
      const u = await transition(tx, c, "claim", "winner", user.id, { patch: { claimedAt: now, dueAt: deliveryDue(now, c.deliveryDays) }, metadata: { eligibilityRechecked: true }, now });
      await writePrivate(tx, c.id, priv);
      return u;
    });
    await notify(db, await fulfillmentTeam(db, c.businessId), { type: "fulfillment.claimed", title: "A winner claimed their prize", body: `Deliver by ${updated.dueAt?.toUTCString()}.`, link: `/studio/${c.businessId}/fulfillment`, dedupeKey: `claimed:${c.id}` });
    return { status: updated.status, dueAt: updated.dueAt };
  });

  app.post("/fulfillment/:id/confirm-receipt", { schema: { tags: ["fulfillment"], params: idParam } }, async (req) => {
    const { c, user } = await asWinner(req, req.params.id);
    const now = new Date();
    const updated = await transition(db, c, "confirm_receipt", "winner", user.id, { patch: { closedAt: now, deliveredAt: c.deliveredAt ?? now, evidenceLevel: "winner_confirmed" }, now });
    await notify(db, await fulfillmentTeam(db, c.businessId), { type: "fulfillment.confirmed", title: "A winner confirmed they received their prize", link: `/studio/${c.businessId}/fulfillment`, dedupeKey: `confirmed:${c.id}` });
    await applyEscalation(db, c.businessId, now);
    return { status: updated.status };
  });

  app.post("/fulfillment/:id/dispute", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } }, schema: { tags: ["fulfillment"], params: idParam, body: disputeSchema } }, async (req) => {
    const { c, user } = await asWinner(req, req.params.id);
    const now = new Date();
    if (!canStillDispute({ status: c.status as FulfillmentStatus, closedAt: c.closedAt }, now)) throw conflict("The window to report a problem with this prize has passed.");
    if (req.body.evidenceAssetId) await requireOwnEvidence(req.body.evidenceAssetId, null, user.id);
    const updated = await transition(db, c, "dispute", "winner", user.id, {
      patch: { disputeReason: req.body.reason, disputeDetails: req.body.details, disputeOpenedAt: now, disputeResolution: null, resolvedAt: null, resolvedBy: null },
      metadata: { reason: req.body.reason, previousStatus: c.status }, evidenceAssetId: req.body.evidenceAssetId ?? null, now,
    });
    await notify(db, await fulfillmentTeam(db, c.businessId), { type: "fulfillment.disputed", title: "A winner reported a problem with their prize", body: "VYBE will review it. Add your evidence on the case.", link: `/studio/${c.businessId}/fulfillment?view=disputed`, dedupeKey: `disputed:${c.id}:${now.getTime()}` });
    await notify(db, await staffUsers(db), { type: "ops.dispute", title: "New prize dispute", link: "/admin/fulfillment?view=disputes", dedupeKey: `ops-dispute:${c.id}:${now.getTime()}` });
    await applyEscalation(db, c.businessId, now);
    return { status: updated.status };
  });

  app.patch("/me/winner-publications/:id", { schema: { tags: ["fulfillment"], params: idParam, body: publicationSettingsSchema } }, async (req) => {
    const user = requireUser(req);
    const [p] = await db.select().from(winnerPublications).where(eq(winnerPublications.id, req.params.id)).limit(1);
    if (!p || p.userId !== user.id) throw notFound("Winner listing");
    if (req.body.locationLevel === "region") {
      if (!req.body.regionId) throw invalid("Choose your region", [{ path: "regionId", message: "Required" }]);
      const [r] = await db.select().from(regions).where(eq(regions.id, req.body.regionId)).limit(1);
      if (!r || r.countryCode !== p.countryCode) throw invalid("Choose a region in your country");
    }
    await db.update(winnerPublications).set({
      consent: req.body.consent, locationLevel: req.body.locationLevel, regionId: req.body.locationLevel === "region" ? req.body.regionId! : null,
      mediaPermission: req.body.consent && req.body.mediaPermission,
    }).where(eq(winnerPublications.id, p.id));
    return { ok: true };
  });

  // ───────────── Sponsor ─────────────

  app.get("/businesses/:id/fulfillment", { schema: { tags: ["fulfillment"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "fulfillment.manage");
    const cases = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.businessId, access.businessId)).orderBy(desc(fulfillmentCases.createdAt)).limit(500);
    const [ledger, [metrics], [biz]] = await Promise.all([
      db.select({ l: rewardLiabilityLedger, title: competitions.title, status: competitions.status }).from(rewardLiabilityLedger)
        .innerJoin(competitions, eq(competitions.id, rewardLiabilityLedger.competitionId)).where(eq(rewardLiabilityLedger.businessId, access.businessId)).orderBy(desc(competitions.endAt)),
      db.select().from(businessFulfillmentMetrics).where(eq(businessFulfillmentMetrics.businessId, access.businessId)),
      db.select().from(businesses).where(eq(businesses.id, access.businessId)),
    ]);
    return {
      cases: await describe(cases),
      ledger: ledger.map(({ l, title, status }) => ({ ...l, competitionTitle: title, competitionStatus: status, outstanding: l.issuedQuantity - l.fulfilledQuantity })),
      metrics: metrics ?? null,
      reliability: metrics ? reliability(metrics) : { show: false, onTimeRate: null },
      frozen: biz!.competitionsFrozenAt ? { at: biz!.competitionsFrozenAt, reason: biz!.competitionsFrozenReason } : null,
      devTools: config.env !== "production",
    };
  });

  app.get("/fulfillment/:id", { schema: { tags: ["fulfillment"], params: idParam } }, async (req) => {
    const { c, access } = await asSponsor(req, req.params.id);
    const [d] = await describe([c], { includeEvents: true });
    const priv = await readPrivate(db, c.id);
    if (priv?.shipping) await audit(db, req, { action: "fulfillment.claim_data_viewed", targetType: "fulfillment_case", targetId: c.id, businessId: access.businessId });
    return { case: d, claim: priv ? { shipping: priv.shipping ?? null, deliveryEmail: priv.deliveryEmail ?? null, note: priv.note ?? null, codeIssued: !!priv.code } : null, purged: !priv && !!c.closedAt };
  });

  async function sponsorAction(req: AnyRequest, id: string, run: (c: FulfillmentCase, userId: string) => Promise<FulfillmentCase>, note: string) {
    const { c, access } = await asSponsor(req, id);
    if (access.business.status !== "active" && access.business.status !== "suspended") throw forbidden();
    const updated = await run(c, req.user!.id);
    await audit(db, req, { action: `fulfillment.${note}`, targetType: "fulfillment_case", targetId: c.id, businessId: c.businessId, metadata: { from: c.status, to: updated.status } });
    return updated;
  }

  app.post("/fulfillment/:id/prepare", { schema: { tags: ["fulfillment"], params: idParam } }, async (req) => {
    const u = await sponsorAction(req, req.params.id, (c, uid) => transition(db, c, "prepare", "business", uid, { patch: { preparedAt: new Date() } }), "prepare");
    return { status: u.status };
  });

  app.post("/fulfillment/:id/ship", { schema: { tags: ["fulfillment"], params: idParam, body: shipSchema } }, async (req) => {
    const u = await sponsorAction(req, req.params.id, async (c, uid) => {
      if (c.method !== "shipping") throw conflict("This prize isn't delivered by shipping.");
      const [dup] = await db.select({ id: fulfillmentCases.id }).from(fulfillmentCases).where(and(eq(fulfillmentCases.trackingNumber, req.body.trackingNumber), sql`${fulfillmentCases.id} <> ${c.id}`)).limit(1);
      if (dup) throw conflict("That tracking number is already used on another prize.");
      const res = await transition(db, c, "ship", "business", uid, { patch: { shippedAt: new Date(), carrier: req.body.carrier, trackingNumber: req.body.trackingNumber }, metadata: { carrier: req.body.carrier } });
      await notify(db, [c.winnerUserId], { type: "prize.shipped", title: "Your prize is on its way", body: `${req.body.carrier} · tracking ${req.body.trackingNumber}`, link: "/me/rewards", dedupeKey: `shipped:${c.id}` });
      return res;
    }, "ship");
    return { status: u.status };
  });

  app.post("/fulfillment/:id/issue-code", { schema: { tags: ["fulfillment"], params: idParam, body: issueCodeSchema } }, async (req) => {
    const u = await sponsorAction(req, req.params.id, async (c, uid) => {
      if (c.method !== "digital_code" && c.method !== "email_voucher") throw conflict("Codes are for digital and voucher prizes.");
      const now = new Date();
      const res = await db.transaction(async (tx) => {
        await writePrivate(tx, c.id, { code: req.body.code, codeInstructions: req.body.instructions });
        // A code issued by the sponsor is sponsor-reported until the winner confirms redemption.
        return transition(tx, c, "issue_code", "business", uid, { patch: { deliveredAt: now, evidenceLevel: "sponsor_reported" }, metadata: { codeIssued: true }, now });
      });
      await notify(db, [c.winnerUserId], { type: "prize.code_issued", title: "Your prize code is ready", body: "Open your rewards to view it — it's only visible to you.", link: "/me/rewards", dedupeKey: `code:${c.id}` });
      return res;
    }, "issue_code");
    return { status: u.status };
  });

  app.post("/fulfillment/:id/mark-delivered", { schema: { tags: ["fulfillment"], params: idParam, body: markDeliveredSchema } }, async (req) => {
    const u = await sponsorAction(req, req.params.id, async (c, uid) => {
      await requireOwnEvidence(req.body.evidenceAssetId, c.businessId, uid);
      const now = new Date();
      const res = await transition(db, c, "mark_delivered", "business", uid, { patch: { deliveredAt: now, evidenceLevel: "sponsor_reported" }, metadata: { note: req.body.note }, evidenceAssetId: req.body.evidenceAssetId, now });
      await notify(db, [c.winnerUserId], { type: "prize.delivered", title: "The sponsor says your prize was delivered", body: "Please confirm you received it — or report a problem.", link: "/me/rewards", dedupeKey: `delivered:${c.id}` });
      return res;
    }, "mark_delivered");
    return { status: u.status };
  });

  app.post("/fulfillment/:id/respond", { schema: { tags: ["fulfillment"], params: idParam, body: z.object({ note: z.string().trim().min(5).max(2000), evidenceAssetId: z.string().uuid().optional() }) } }, async (req) => {
    const u = await sponsorAction(req, req.params.id, async (c, uid) => {
      if (req.body.evidenceAssetId) await requireOwnEvidence(req.body.evidenceAssetId, c.businessId, uid);
      return transition(db, c, "respond", "business", uid, { metadata: { note: req.body.note }, evidenceAssetId: req.body.evidenceAssetId ?? null });
    }, "respond");
    return { status: u.status };
  });

  app.post("/businesses/:id/fulfillment/bulk-prepare", { schema: { tags: ["fulfillment"], params: idParam, body: z.object({ caseIds: z.array(z.string().uuid()).min(1).max(100) }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "fulfillment.manage");
    const cases = await db.select().from(fulfillmentCases).where(and(inArray(fulfillmentCases.id, req.body.caseIds), eq(fulfillmentCases.businessId, access.businessId)));
    const results: { id: string; ok: boolean; reason?: string }[] = [];
    for (const c of cases) {
      try { await transition(db, c, "prepare", "business", req.user!.id, { patch: { preparedAt: new Date() } }); results.push({ id: c.id, ok: true }); }
      catch (e) { results.push({ id: c.id, ok: false, reason: (e as Error).message }); }
    }
    await audit(db, req, { action: "fulfillment.bulk_prepare", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { count: results.filter((r) => r.ok).length } });
    return { results, notFound: req.body.caseIds.length - cases.length };
  });

  /** Shipping manifest (CSV). Contains personal data — fulfilment team only, audited. */
  app.get("/businesses/:id/fulfillment/manifest", { schema: { tags: ["fulfillment"], params: idParam } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "fulfillment.manage");
    const cases = await db.select().from(fulfillmentCases).where(and(eq(fulfillmentCases.businessId, access.businessId), eq(fulfillmentCases.method, "shipping"), inArray(fulfillmentCases.status, ["claimed", "preparing"])));
    const [described] = [await describe(cases)];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["case_id", "competition", "prize", "due_at", "name", "line1", "line2", "city", "region", "postal_code", "country", "phone"].join(",")];
    for (const d of described) {
      const s = (await readPrivate(db, d.id))?.shipping;
      rows.push([d.id, d.competition.title, d.prize?.title ?? d.reward?.title, d.dueAt?.toISOString(), s?.fullName, s?.line1, s?.line2, s?.city, s?.region, s?.postalCode, s?.country, s?.phone].map(esc).join(","));
    }
    await audit(db, req, { action: "fulfillment.manifest_exported", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { rows: rows.length - 1 } });
    return reply.header("content-type", "text/csv; charset=utf-8").header("content-disposition", `attachment; filename="vybe-shipping-manifest-${new Date().toISOString().slice(0, 10)}.csv"`).header("cache-control", "no-store").send(rows.join("\n"));
  });

  // ───────────── Carrier webhook (provider evidence) ─────────────

  /** Shared by the signed webhook and the development simulator. Duplicate events are ignored. */
  async function processCarrierEvent(evt: z.infer<typeof carrierWebhookSchema>) {
    const inserted = await db.insert(carrierEvents).values({ eventId: evt.eventId, trackingNumber: evt.trackingNumber, status: evt.status, occurredAt: new Date(evt.occurredAt) }).onConflictDoNothing().returning();
    if (!inserted.length) return { duplicate: true, matched: false };
    const [c] = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.trackingNumber, evt.trackingNumber)).limit(1);
    if (!c || c.status !== "shipped") return { duplicate: false, matched: !!c };
    const now = new Date(evt.occurredAt);
    if (evt.status === "delivered") {
      await transition(db, c, "carrier_delivered", "provider", null, { patch: { deliveredAt: now, evidenceLevel: "provider_confirmed", providerReference: evt.eventId }, metadata: { carrierEvent: evt.eventId }, now: new Date() });
      await notify(db, [c.winnerUserId], { type: "prize.delivered", title: "Your prize was delivered", body: "The carrier confirmed delivery. Let us know if anything's wrong.", link: "/me/rewards", dedupeKey: `delivered:${c.id}` });
      await applyEscalation(db, c.businessId);
    } else {
      await transition(db, c, "carrier_update", "provider", null, { metadata: { carrierStatus: evt.status, carrierEvent: evt.eventId } });
    }
    return { duplicate: false, matched: true };
  }

  // Scoped child context so only the webhook keeps the raw body (signatures are computed over the exact bytes sent).
  await app.register(async (hook) => {
    hook.removeContentTypeParser("application/json");
    hook.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 16_384 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, JSON.parse(body as string)); } catch { done(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }), undefined); }
    });
    hook.post("/webhooks/carrier", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } }, schema: { tags: ["webhooks"], body: carrierWebhookSchema } }, async (req, reply) => {
      const sig = String(req.headers["x-vybe-signature"] ?? "");
      const expected = signCarrierPayload(config.carrierWebhookSecret, (req as unknown as { rawBody: string }).rawBody);
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw forbidden("Invalid signature");
      return reply.status(200).send(await processCarrierEvent(req.body as z.infer<typeof carrierWebhookSchema>)); // validated by the zod schema above
    });
  });

  if (config.env !== "production") {
    /** ⚠️ DEVELOPMENT ONLY — simulates a carrier scan so the provider-confirmed path can be demoed without a real carrier. */
    app.post("/dev/carrier/:id/simulate", { schema: { tags: ["dev"], params: idParam, body: z.object({ status: z.enum(["in_transit", "delivered"]) }) } }, async (req) => {
      const { c } = await asSponsor(req, req.params.id);
      if (!c.trackingNumber) throw conflict("Ship the prize with a tracking number first.");
      return processCarrierEvent({ eventId: `sim-${randomUUID()}`, trackingNumber: c.trackingNumber, status: req.body.status, occurredAt: new Date().toISOString() });
    });
  }

};

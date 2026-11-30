/**
 * X3 affiliate marketplace and creator earnings.
 * Checkout happens on the business's own site, so VYBE can't see sales itself: the business reports purchases and
 * refunds through a signed postback (HMAC-SHA256 of the raw body with its own secret). Commissions are held for the
 * returns window, then become available. Suspicious conversions are held for review. No money moves on VYBE.
 */
import {
  affiliateConversions, affiliateLinks, affiliateOffers, businessMembers, businessPostbackKeys, businesses, creatorProfiles, ledgerEntries, userProfiles, type Db,
} from "@vybe/db";
import { decryptJson, encryptJson } from "@vybe/db/crypto";
import {
  AFFILIATE_DISCLOSURE, affiliateOfferSchema, affiliatePostbackSchema, commissionFor, EARNING_CATEGORIES, PAYOUT_NOTE, type EarningCategory,
} from "@vybe/domain";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { post } from "../lib/ledger";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const ALPHA = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const VELOCITY_LIMIT = 20; // purchases per code per hour before conversions are held for review

export const signPostback = (secret: string, rawBody: string) => createHmac("sha256", secret).update(rawBody).digest("hex");

/** Release held commissions whose returns window has passed (pending → available). Idempotent. */
export async function tickAffiliates(db: Db, now = new Date()) {
  const due = await db.select({ c: affiliateConversions, creatorId: affiliateLinks.creatorId }).from(affiliateConversions).innerJoin(affiliateLinks, eq(affiliateLinks.id, affiliateConversions.linkId))
    .where(and(isNull(affiliateConversions.releasedAt), lte(affiliateConversions.availableAt, now), eq(affiliateConversions.review, "ok"), eq(affiliateConversions.event, "purchase"))).limit(200);
  for (const { c, creatorId } of due) {
    await db.transaction(async (tx) => {
      const base = { ledger: "creator_earnings" as const, accountType: "user" as const, accountId: creatorId, scopeId: c.businessId, unit: c.currency, kind: "affiliate_commission", referenceType: "affiliate_conversion", referenceId: c.id };
      await post(tx as unknown as Db, { ...base, amount: -c.commissionMinor, bucket: "pending", idempotencyKey: `aff:${c.id}:release-out`, memo: `Order ${c.orderRef} confirmed` });
      await post(tx as unknown as Db, { ...base, amount: c.commissionMinor, bucket: "available", idempotencyKey: `aff:${c.id}:release-in`, memo: `Order ${c.orderRef} confirmed` });
      await tx.update(affiliateConversions).set({ releasedAt: now }).where(eq(affiliateConversions.id, c.id));
    });
  }
  return { released: due.length };
}

export const affiliateRoutes: ModulePlugin = async (app, { db }) => {
  const flag = (req: AnyRequest) => requireFlag(db, "affiliates", req.user ?? null);

  // ───────────── Business: offers, links, postback key ─────────────

  app.post("/businesses/:id/affiliate-offers", { schema: { tags: ["affiliates"], params: idParam, body: affiliateOfferSchema } }, async (req, reply) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await flag(req);
    if (a.business.status !== "active") throw conflict("Restricted businesses can't run affiliate offers.");
    const [o] = await db.insert(affiliateOffers).values({ ...req.body, businessId: a.businessId }).returning();
    await audit(db, req, { action: "affiliates.offer_created", targetType: "affiliate_offer", targetId: o!.id, businessId: a.businessId, metadata: { commissionBps: o!.commissionBps } });
    return reply.status(201).send({ offer: o });
  });

  app.patch("/affiliate-offers/:id", { schema: { tags: ["affiliates"], params: idParam, body: affiliateOfferSchema.partial() } }, async (req) => {
    const [o] = await db.select().from(affiliateOffers).where(eq(affiliateOffers.id, req.params.id));
    if (!o) throw notFound("Offer");
    await requireBusinessAccess(db, req, o.businessId, "campaigns.manage");
    // Commission changes apply to new conversions only; existing ones keep the rate they were earned at.
    const [u] = await db.update(affiliateOffers).set(req.body).where(eq(affiliateOffers.id, o.id)).returning();
    await audit(db, req, { action: "affiliates.offer_updated", targetType: "affiliate_offer", targetId: o.id, businessId: o.businessId, metadata: { fields: Object.keys(req.body) } });
    return { offer: u };
  });

  app.get("/businesses/:id/affiliates", { schema: { tags: ["affiliates"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    const offers = await db.select().from(affiliateOffers).where(eq(affiliateOffers.businessId, a.businessId)).orderBy(desc(affiliateOffers.createdAt));
    const links = await db.select({ l: affiliateLinks, handle: userProfiles.handle, name: userProfiles.displayName,
      sales: sql<number>`(select count(*)::int from ${affiliateConversions} c where c.link_id = ${affiliateLinks.id} and c.event = 'purchase')`,
      owed: sql<number>`(select coalesce(sum(case when c.event = 'purchase' then c.commission_minor else -c.commission_minor end), 0)::int from ${affiliateConversions} c where c.link_id = ${affiliateLinks.id} and c.review = 'ok')`,
      held: sql<number>`(select count(*)::int from ${affiliateConversions} c where c.link_id = ${affiliateLinks.id} and c.review = 'flagged')`,
      currency: sql<string | null>`(select c.currency from ${affiliateConversions} c where c.link_id = ${affiliateLinks.id} order by c.created_at desc limit 1)` })
      .from(affiliateLinks).innerJoin(userProfiles, eq(userProfiles.userId, affiliateLinks.creatorId)).where(eq(affiliateLinks.businessId, a.businessId)).orderBy(desc(affiliateLinks.createdAt));
    const [key] = await db.select({ lastFour: businessPostbackKeys.lastFour, createdAt: businessPostbackKeys.createdAt }).from(businessPostbackKeys).where(eq(businessPostbackKeys.businessId, a.businessId));
    return { offers, links: links.map(({ l, ...r }) => ({ ...l, ...r })), postbackKey: key ?? null, canManageKey: a.permissions.has("business.settings.manage") };
  });

  for (const status of ["approved", "rejected"] as const) {
    app.post(`/affiliate-links/:id/${status === "approved" ? "approve" : "reject"}`, { schema: { tags: ["affiliates"], params: idParam } }, async (req) => {
      const [l] = await db.select().from(affiliateLinks).where(eq(affiliateLinks.id, req.params.id));
      if (!l) throw notFound("Link");
      await requireBusinessAccess(db, req, l.businessId, "campaigns.manage");
      const [u] = await db.update(affiliateLinks).set({ status }).where(and(eq(affiliateLinks.id, l.id), eq(affiliateLinks.status, "pending"))).returning();
      if (!u) throw conflict("This request was already decided.");
      await notify(db, [l.creatorId], { type: "message.affiliate", title: status === "approved" ? `Approved: your affiliate code ${l.code}` : "Your affiliate request wasn't approved", link: "/me/affiliates", dedupeKey: `afflink:${l.id}:${status}` });
      return { link: u };
    });
  }

  /** Create or rotate the postback secret. Shown once; stored encrypted (it's needed to verify signatures). */
  app.post("/businesses/:id/postback-key", { schema: { tags: ["affiliates"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "business.settings.manage");
    const secret = `vpk_${randomBytes(24).toString("hex")}`;
    const values = { secretEnc: encryptJson({ secret }), lastFour: secret.slice(-4), createdBy: req.user!.id, createdAt: new Date() };
    await db.insert(businessPostbackKeys).values({ businessId: a.businessId, ...values }).onConflictDoUpdate({ target: businessPostbackKeys.businessId, set: values });
    await audit(db, req, { action: "affiliates.postback_key_rotated", targetType: "business", targetId: a.businessId, businessId: a.businessId });
    return { secret, lastFour: values.lastFour, note: "Copy it now — it won't be shown again. Rotating replaces the old secret immediately." };
  });

  // ───────────── Creators: browse, join, links ─────────────

  app.get("/affiliate-offers", { schema: { tags: ["affiliates"] } }, async (req) => {
    await flag(req);
    const rows = await db.select({ o: affiliateOffers, name: businesses.name, slug: businesses.slug, logoUrl: businesses.logoUrl }).from(affiliateOffers).innerJoin(businesses, eq(businesses.id, affiliateOffers.businessId))
      .where(and(eq(affiliateOffers.status, "active"), eq(businesses.status, "active"))).orderBy(desc(affiliateOffers.commissionBps)).limit(60);
    const mine = req.user ? new Map((await db.select().from(affiliateLinks).where(eq(affiliateLinks.creatorId, req.user.id))).map((l) => [l.offerId, l])) : new Map();
    return { data: rows.map(({ o, ...b }) => ({ ...o, business: b, myLink: mine.get(o.id) ? { code: mine.get(o.id)!.code, status: mine.get(o.id)!.status } : null })), disclosure: AFFILIATE_DISCLOSURE };
  });

  app.post("/affiliate-offers/:id/join", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } }, schema: { tags: ["affiliates"], params: idParam } }, async (req, reply) => {
    const user = requireUser(req);
    await flag(req);
    const [cp] = await db.select().from(creatorProfiles).where(eq(creatorProfiles.userId, user.id));
    if (!cp || cp.status !== "active") throw forbidden("Set up your creator profile first.");
    const [o] = await db.select().from(affiliateOffers).where(and(eq(affiliateOffers.id, req.params.id), eq(affiliateOffers.status, "active")));
    if (!o) throw notFound("Offer");
    const [m] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, o.businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
    if (m) throw forbidden("You can't earn commission from your own business.");
    const [p] = await db.select({ handle: userProfiles.handle }).from(userProfiles).where(eq(userProfiles.userId, user.id));
    const prefix = p!.handle.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 8) || "VYBE";
    let link;
    for (let i = 0; i < 5 && !link; i++) {
      const code = `${prefix}-${Array.from({ length: 4 }, () => ALPHA[randomInt(ALPHA.length)]).join("")}`;
      [link] = await db.insert(affiliateLinks).values({ offerId: o.id, businessId: o.businessId, creatorId: user.id, code, status: o.autoApprove ? "approved" : "pending" }).onConflictDoNothing().returning();
      if (!link) {
        const [existing] = await db.select().from(affiliateLinks).where(and(eq(affiliateLinks.offerId, o.id), eq(affiliateLinks.creatorId, user.id)));
        if (existing) throw conflict("You've already joined this offer.");
      }
    }
    return reply.status(201).send({ link, disclosure: AFFILIATE_DISCLOSURE });
  });

  app.get("/me/affiliates", { schema: { tags: ["affiliates"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ l: affiliateLinks, o: affiliateOffers, business: businesses.name, slug: businesses.slug,
      sales: sql<number>`(select count(*)::int from ${affiliateConversions} c where c.link_id = ${affiliateLinks.id} and c.event = 'purchase')` })
      .from(affiliateLinks).innerJoin(affiliateOffers, eq(affiliateOffers.id, affiliateLinks.offerId)).innerJoin(businesses, eq(businesses.id, affiliateLinks.businessId))
      .where(eq(affiliateLinks.creatorId, user.id)).orderBy(desc(affiliateLinks.createdAt));
    return {
      data: rows.map(({ l, o, business, slug, sales }) => ({
        id: l.id, code: l.code, status: l.status, clicks: l.clicks, sales, shareUrl: `/r/${l.code}`,
        offer: { id: o.id, title: o.title, commissionBps: o.commissionBps, attributionDays: o.attributionDays, holdDays: o.holdDays, status: o.status, terms: o.terms }, business: { name: business, slug },
      })),
      disclosure: AFFILIATE_DISCLOSURE,
    };
  });

  /** Public tracking link: count the click, then send the visitor to the business (or the offer's first product). */
  app.get("/r/:code", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } }, schema: { tags: ["affiliates"], params: z.object({ code: z.string().max(24) }) } }, async (req, reply) => {
    const code = req.params.code.toUpperCase();
    const [row] = await db.select({ l: affiliateLinks, o: affiliateOffers, slug: businesses.slug }).from(affiliateLinks).innerJoin(affiliateOffers, eq(affiliateOffers.id, affiliateLinks.offerId))
      .innerJoin(businesses, eq(businesses.id, affiliateLinks.businessId)).where(eq(affiliateLinks.code, code));
    if (!row || row.l.status !== "approved" || row.o.status !== "active") return reply.redirect("/", 302);
    await db.update(affiliateLinks).set({ clicks: sql`${affiliateLinks.clicks} + 1` }).where(eq(affiliateLinks.id, row.l.id));
    const target = row.o.productIds.length === 1 ? `/p/${row.o.productIds[0]}` : `/b/${row.slug}?tab=shop`;
    return reply.redirect(`${target}${target.includes("?") ? "&" : "?"}aff=${encodeURIComponent(code)}`, 302);
  });

  // ───────────── Merchant postback (signed) ─────────────

  await app.register(async (hook) => {
    hook.removeContentTypeParser("application/json");
    hook.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 8_192 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, JSON.parse(body as string)); } catch { done(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }), undefined); }
    });
    hook.post("/affiliate/postback", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } }, schema: { tags: ["affiliates"], body: affiliatePostbackSchema } }, async (req, reply) => {
      const businessId = String(req.headers["x-vybe-business"] ?? "");
      const sig = String(req.headers["x-vybe-signature"] ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(businessId)) throw forbidden("Invalid signature");
      const [key] = await db.select().from(businessPostbackKeys).where(eq(businessPostbackKeys.businessId, businessId));
      if (!key) throw forbidden("Invalid signature");
      const expected = signPostback(decryptJson<{ secret: string }>(key.secretEnc).secret, (req as unknown as { rawBody: string }).rawBody);
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw forbidden("Invalid signature");

      const v = req.body as z.infer<typeof affiliatePostbackSchema>;
      const [row] = await db.select({ l: affiliateLinks, o: affiliateOffers }).from(affiliateLinks).innerJoin(affiliateOffers, eq(affiliateOffers.id, affiliateLinks.offerId)).where(eq(affiliateLinks.code, v.code));
      if (!row || row.l.businessId !== businessId) throw notFound("Code");
      const { l, o } = row;
      const clickedAt = new Date(v.clickedAt);
      const now = new Date();
      const base = { ledger: "creator_earnings" as const, accountType: "user" as const, accountId: l.creatorId, scopeId: businessId, unit: v.currency, kind: "affiliate_commission", referenceType: "affiliate_conversion" };

      if (v.event === "purchase") {
        if (l.status !== "approved") return reply.status(200).send({ accepted: false, reason: "Code isn't approved" });
        if (clickedAt > now || clickedAt < l.createdAt || now.getTime() - clickedAt.getTime() > o.attributionDays * 86_400_000) {
          return reply.status(200).send({ accepted: false, reason: `Outside the ${o.attributionDays}-day attribution window` });
        }
        const [recent] = await db.select({ n: sql<number>`count(*)::int` }).from(affiliateConversions).where(and(eq(affiliateConversions.linkId, l.id), eq(affiliateConversions.event, "purchase"), gte(affiliateConversions.createdAt, new Date(now.getTime() - 3_600_000))));
        const flagged = (recent?.n ?? 0) >= VELOCITY_LIMIT;
        const commission = commissionFor(v.amountMinor, o.commissionBps);
        const out = await db.transaction(async (tx) => {
          const [c] = await tx.insert(affiliateConversions).values({
            linkId: l.id, businessId, orderRef: v.orderRef, event: "purchase", amountMinor: v.amountMinor, currency: v.currency, commissionMinor: commission,
            review: flagged ? "flagged" : "ok", reviewReason: flagged ? "Unusually many orders in an hour" : null, availableAt: new Date(now.getTime() + o.holdDays * 86_400_000),
          }).onConflictDoNothing().returning();
          if (!c) return { duplicate: true as const };
          if (commission > 0) await post(tx as unknown as Db, { ...base, amount: commission, bucket: flagged ? "held" : "pending", referenceId: c.id, memo: `Order ${v.orderRef}`, idempotencyKey: `aff:${c.id}:earn` });
          return { duplicate: false as const, c };
        });
        if (!out.duplicate && commission > 0) await notify(db, [l.creatorId], { type: "message.affiliate", title: `New sale with code ${l.code}`, body: flagged ? "This one is being checked before it counts." : `Pending for ${o.holdDays} days (returns window).`, link: "/me/earnings", dedupeKey: `aff:${out.c.id}` });
        return reply.status(200).send({ accepted: true, duplicate: out.duplicate, commissionMinor: commission, held: flagged });
      }

      // Refund: reverse the commission from the bucket it's in now.
      const [orig] = await db.select().from(affiliateConversions).where(and(eq(affiliateConversions.linkId, l.id), eq(affiliateConversions.orderRef, v.orderRef), eq(affiliateConversions.event, "purchase")));
      if (!orig) throw notFound("Order");
      const refund = Math.min(orig.commissionMinor, commissionFor(v.amountMinor, Math.round(orig.commissionMinor * 10_000 / orig.amountMinor) || o.commissionBps));
      const out = await db.transaction(async (tx) => {
        const [c] = await tx.insert(affiliateConversions).values({
          linkId: l.id, businessId, orderRef: v.orderRef, event: "refund", amountMinor: v.amountMinor, currency: v.currency, commissionMinor: refund, review: "ok", availableAt: now, releasedAt: now,
        }).onConflictDoNothing().returning();
        if (!c) return true;
        const bucket = orig.review === "flagged" ? "held" : orig.releasedAt ? "available" : "pending";
        if (refund > 0) await post(tx as unknown as Db, { ...base, amount: -refund, bucket, referenceId: c.id, memo: `Refund on order ${v.orderRef}`, idempotencyKey: `aff:${c.id}:refund` });
        return false;
      });
      return reply.status(200).send({ accepted: true, duplicate: out, commissionReversedMinor: refund });
    });
  });

  // ───────────── Earnings Center ─────────────

  app.get("/me/earnings", { schema: { tags: ["earnings"] } }, async (req) => {
    const user = requireUser(req);
    await requireFlag(db, "earnings", req.user);
    const sums = await db.select({ kind: ledgerEntries.kind, bucket: ledgerEntries.bucket, unit: ledgerEntries.unit, total: sql<string>`sum(${ledgerEntries.amount})` }).from(ledgerEntries)
      .where(and(eq(ledgerEntries.ledger, "creator_earnings"), eq(ledgerEntries.accountType, "user"), eq(ledgerEntries.accountId, user.id)))
      .groupBy(ledgerEntries.kind, ledgerEntries.bucket, ledgerEntries.unit);
    const categories = (Object.keys(EARNING_CATEGORIES) as EarningCategory[]).map((k) => {
      const rows = sums.filter((s) => s.kind === k);
      const byUnit = new Map<string, { available: number; pending: number; held: number }>();
      for (const r of rows) {
        const cur = byUnit.get(r.unit) ?? { available: 0, pending: 0, held: 0 };
        cur[r.bucket as "available" | "pending" | "held"] += Number(r.total);
        byUnit.set(r.unit, cur);
      }
      return { key: k, ...EARNING_CATEGORIES[k], totals: [...byUnit.entries()].map(([currency, t]) => ({ currency, ...t })) };
    });
    const history = await db.select({ e: ledgerEntries, business: businesses.name }).from(ledgerEntries).leftJoin(businesses, eq(businesses.id, ledgerEntries.scopeId))
      .where(and(eq(ledgerEntries.ledger, "creator_earnings"), eq(ledgerEntries.accountId, user.id), sql`${ledgerEntries.idempotencyKey} not like '%release-out'`))
      .orderBy(desc(ledgerEntries.createdAt)).limit(100);
    return {
      categories,
      history: history.map(({ e, business }) => ({ id: e.id, kind: e.kind, bucket: e.bucket, amount: e.amount, currency: e.unit, memo: e.memo, business, at: e.createdAt })),
      payouts: { available: false, note: PAYOUT_NOTE },
    };
  });

  void invalid;
};

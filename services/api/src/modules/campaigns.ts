/**
 * Expansion X5: the Smart Campaign Builder on top of Ads v1, signed conversion postbacks, and the Studio
 * conversions report. Serving, pacing, review and the ad library stay in ads.ts.
 *
 * Conversions are only what a merchant reports through a postback signed with the business's postback key
 * (the same key and HMAC-SHA256 scheme as affiliate postbacks). VYBE never infers purchases.
 */
import {
  adCampaigns, adClicks, adConversions, adDaily, affiliateConversions, businessMembers, businessPostbackKeys, businesses, categories, competitions,
  countryPolicies, products, userProfiles, users, videos, type AdCampaign, type Db,
} from "@vybe/db";
import { decryptJson } from "@vybe/db/crypto";
import {
  AD_CPM_MINOR, AD_CTA_LABEL, AD_GOAL_INFO, activeDays, adConversionSchema, campaignDraftSchema, campaignEstimate, campaignLaunchSchema, campaignMetrics,
  CONVERSION_NOTE, conversionWindowCheck, evaluatePolicy, toMinor, type CampaignDraft,
} from "@vybe/domain";
import { timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { requireStepUp } from "../lib/guards";
import { notify } from "../lib/notify";
import { requireBusinessAccess, type AnyRequest } from "../lib/session";
import { signPostback } from "./affiliates";
import { loadProducts, isPublic } from "./catalog/service";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const OPEN_COMPETITION: ("scheduled" | "active")[] = ["scheduled", "active"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const yearsAgo = (n: number, now = new Date()) => { const d = new Date(now); d.setUTCFullYear(d.getUTCFullYear() - n); return iso(d); };

type Access = Awaited<ReturnType<typeof requireBusinessAccess>>;

/** The business's own past results, which are the only basis for click and purchase estimates. */
async function history(db: Db, businessId: string) {
  const [h] = await db.select({
    impressions: sql<number>`coalesce(sum(${adCampaigns.impressions}), 0)::int`, clicks: sql<number>`coalesce(sum(${adCampaigns.clicks}), 0)::int`,
    conversions: sql<number>`coalesce(sum(${adCampaigns.conversions}), 0)::int`,
  }).from(adCampaigns).where(and(eq(adCampaigns.businessId, businessId), inArray(adCampaigns.status, ["active", "paused", "completed"])));
  return { impressions: h?.impressions ?? 0, clicks: h?.clicks ?? 0, conversions: h?.conversions ?? 0 };
}

/** Accounts that could see the campaign today: active, old enough, in the countries, matching a chosen interest, not on the team. */
async function audienceSize(db: Db, businessId: string, d: Pick<CampaignDraft, "countries" | "minAge" | "interests">) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(
      eq(users.status, "active"), inArray(users.country, d.countries), sql`${users.birthDate} <= ${yearsAgo(d.minAge)}`,
      d.interests.length ? sql`${userProfiles.interests} && ARRAY[${sql.join(d.interests.map((i) => sql`${i}`), sql`, `)}]::text[]` : undefined,
      sql`not exists (select 1 from business_members bm where bm.user_id = ${users.id} and bm.business_id = ${businessId} and bm.status = 'active')`,
    ));
  return r?.n ?? 0;
}

export const campaignRoutes: ModulePlugin = async (app, { db }) => {
  const staffIds = async () => (await db.select({ id: users.id }).from(users).where(inArray(users.platformRole, ["moderator", "admin"]))).map((u) => u.id);
  const hasPostbackKey = async (businessId: string) => (await db.select({ id: businessPostbackKeys.businessId }).from(businessPostbackKeys).where(eq(businessPostbackKeys.businessId, businessId))).length > 0;

  async function eligibility(access: Access) {
    const [cat] = access.business.categoryId ? await db.select().from(categories).where(eq(categories.id, access.business.categoryId)) : [];
    return { verified: access.business.verificationStatus === "verified", restrictedCategory: !!cat?.restricted, active: access.business.status === "active" };
  }

  /** Every server-side check the builder relies on. Returns the resolved destination. */
  async function validate(access: Access, d: CampaignDraft, req: AnyRequest) {
    const el = await eligibility(access);
    if (!el.active) throw forbidden("Your business can't advertise right now.");
    if (!el.verified) throw forbidden("Only verified businesses can advertise. Request verification from your business profile.");
    if (el.restrictedCategory) throw forbidden("Businesses in restricted categories can't run ads yet.");
    const policies = await db.select().from(countryPolicies).where(eq(countryPolicies.featureKey, "ads"));
    const blocked = d.countries.filter((c) => !evaluatePolicy(policies, c, "ads", null).allowed);
    if (blocked.length) throw invalid(`Ads aren't available in: ${blocked.join(", ")}.`, [{ path: "countries", message: "Not available" }]);
    const [v] = await db.select().from(videos).where(and(eq(videos.id, d.videoId), eq(videos.businessId, access.businessId))).limit(1);
    if (!v || v.status !== "published" || v.moderationStatus !== "approved" || v.visibility !== "public") throw invalid("Promote one of your published, public videos.", [{ path: "videoId", message: "Not eligible" }]);
    if (d.interests.length) {
      const cats = await db.select({ slug: categories.slug, restricted: categories.restricted }).from(categories).where(inArray(categories.slug, d.interests));
      if (cats.length !== new Set(d.interests).size || cats.some((c) => c.restricted)) throw invalid("Choose interests from the list.", [{ path: "interests", message: "Unknown interest" }]);
    }
    let product: { id: string; title: string; kind: string } | null = null;
    if (d.productId) {
      const [p] = await loadProducts(db, [d.productId], null);
      if (!p || p.business.id !== access.businessId || !isPublic(p as never, access.business.status)) throw invalid("Choose one of your published products or services.", [{ path: "productId", message: "Not eligible" }]);
      if (d.cta === "book_now" && p.kind !== "service") throw invalid("“Book now” is for services.", [{ path: "cta", message: "Use “Shop now”" }]);
      // Don't advertise a product to countries it can't be delivered to.
      const noShip = p.kind === "service" || !p.shipsTo ? [] : d.countries.filter((c) => !p.shipsTo!.includes(c));
      if (noShip.length) throw invalid(`${p.title} doesn't ship to: ${noShip.join(", ")}. Remove those countries or choose another product.`, [{ path: "countries", message: "Product doesn't ship there" }]);
      if (d.objective === "conversions" && p.kind !== "service" && !p.checkoutUrl) throw invalid("Purchases are reported from your checkout. Add a checkout link to this product first.", [{ path: "productId", message: "No checkout link" }]);
      product = { id: p.id, title: p.title, kind: p.kind };
    }
    let competition: { id: string; title: string } | null = null;
    if (d.competitionId) {
      const [c] = await db.select().from(competitions).where(and(eq(competitions.id, d.competitionId), eq(competitions.businessId, access.businessId)));
      if (!c || !(OPEN_COMPETITION as string[]).includes(c.status)) throw invalid("Choose one of your open competitions.", [{ path: "competitionId", message: "Not open" }]);
      competition = { id: c.id, title: c.title };
    }
    if (d.objective === "conversions") {
      await requireFlag(db, "conversion_tracking", req.user ?? null);
      if (!(await hasPostbackKey(access.businessId))) throw invalid("Create a postback key first (Studio → Affiliates), so your store can report purchases.", [{ path: "objective", message: "Postback key needed" }]);
    }
    const budgetMinor = toMinor(d.budget, d.currency)!;
    const cpm = AD_CPM_MINOR[d.currency]!;
    if (budgetMinor < cpm * 4) throw invalid(`The minimum budget buys 4,000 impressions (${(cpm * 4 / 100).toFixed(2)} ${d.currency}).`, [{ path: "budget", message: "Too low" }]);
    const startAt = new Date(d.startAt), endAt = new Date(d.endAt);
    if (endAt.getTime() < Date.now()) throw invalid("The end date has passed.", [{ path: "endAt", message: "In the past" }]);
    const days = activeDays(d.schedule, startAt, endAt);
    if (days === 0) throw invalid("Your schedule has no hours between the start and end dates.", [{ path: "schedule", message: "No delivery hours" }]);
    return { budgetMinor, cpm, startAt, endAt, days, product, competition, video: v };
  }

  async function estimateFor(access: Access, d: CampaignDraft, checked: Awaited<ReturnType<typeof validate>>) {
    const audience = await audienceSize(db, access.businessId, d);
    return campaignEstimate({ budgetMinor: checked.budgetMinor, cpmMinor: checked.cpm, audience, activeDays: checked.days, history: await history(db, access.businessId) });
  }

  // ───────────── Builder ─────────────

  /** Everything the wizard needs: goals and whether each is available, own products and competitions, interests, prices. */
  app.get("/businesses/:id/campaign-builder", { schema: { tags: ["ads"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await requireFlag(db, "smart_campaigns", req.user ?? null);
    const el = await eligibility(access);
    const postbackKey = await hasPostbackKey(access.businessId);
    const own = await db.select({ id: products.id }).from(products).where(and(eq(products.businessId, access.businessId), eq(products.status, "active"), eq(products.policyStatus, "approved"))).orderBy(desc(products.createdAt)).limit(50);
    const prods = own.length ? await loadProducts(db, own.map((r) => r.id), null) : [];
    const comps = await db.select({ id: competitions.id, title: competitions.title, status: competitions.status }).from(competitions)
      .where(and(eq(competitions.businessId, access.businessId), inArray(competitions.status, OPEN_COMPETITION))).orderBy(desc(competitions.createdAt)).limit(20);
    const cats = await db.select({ slug: categories.slug, name: categories.name }).from(categories).where(eq(categories.restricted, false)).orderBy(asc(categories.sortOrder));
    const conversionsOn = await requireFlag(db, "conversion_tracking", req.user ?? null).then(() => true, () => false);
    return {
      eligibility: el,
      goals: Object.entries(AD_GOAL_INFO).map(([key, g]) => ({
        key, label: g.label, help: g.help, ctas: g.ctas.map((c) => ({ key: c, label: AD_CTA_LABEL[c] })), destination: g.destination,
        available: key === "conversions" ? conversionsOn && postbackKey && prods.some((p) => p.checkoutUrl || p.kind === "service")
          : key === "competition_entries" ? comps.length > 0 : key === "product_traffic" ? prods.length > 0 : true,
        unavailableReason: key === "conversions" ? (!conversionsOn ? "Conversion tracking isn't switched on." : !postbackKey ? "Create a postback key first so your store can report purchases." : "Add a product with a checkout link first.")
          : key === "competition_entries" ? "You have no open competitions." : key === "product_traffic" ? "Publish a product or service first." : null,
      })),
      products: prods.map((p) => ({ id: p.id, title: p.title, kind: p.kind, price: p.price, currency: p.currency, imageUrl: p.images[0]?.url ?? null, hasCheckout: !!p.checkoutUrl })),
      competitions: comps,
      interests: cats,
      cpm: AD_CPM_MINOR,
      postbackKey,
      history: await history(db, access.businessId),
      billing: "mock",
    };
  });

  /** Labelled estimate for the current draft. Runs every server check so the wizard shows real errors early. */
  app.post("/businesses/:id/campaign-estimate", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["ads"], params: idParam, body: campaignDraftSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await requireFlag(db, "smart_campaigns", req.user ?? null);
    const checked = await validate(access, req.body, req);
    return { estimate: await estimateFor(access, req.body, checked), budgetMinor: checked.budgetMinor, dailyCapMinor: Math.ceil(checked.budgetMinor / checked.days) };
  });

  /** Launch = submit for review, after an explicit confirmation of the exact budget. A repeated request id returns the same campaign. */
  app.post("/businesses/:id/campaigns", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["ads"], params: idParam, body: campaignLaunchSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await requireFlag(db, "smart_campaigns", req.user ?? null);
    requireStepUp(req);
    const { draft: d, requestId } = req.body;
    const [existing] = await db.select().from(adCampaigns).where(and(eq(adCampaigns.businessId, access.businessId), eq(adCampaigns.clientRequestId, requestId)));
    if (existing) return reply.status(200).send({ campaign: { id: existing.id, status: existing.status }, duplicate: true });
    const checked = await validate(access, d, req);
    const estimate = await estimateFor(access, d, checked);
    const [c] = await db.insert(adCampaigns).values({
      businessId: access.businessId, createdBy: req.user!.id, name: d.name, objective: d.objective, videoId: d.videoId, currency: d.currency,
      budgetMinor: checked.budgetMinor, startAt: checked.startAt, endAt: checked.endAt, countries: d.countries, minAge: d.minAge,
      format: d.format, cta: d.cta, productId: d.productId, competitionId: d.competitionId, interests: [...new Set(d.interests)], schedule: d.schedule,
      attributionDays: d.attributionDays, estimate: estimate as unknown as Record<string, unknown>, launchConfirmedAt: new Date(), clientRequestId: requestId,
    }).onConflictDoNothing().returning();
    if (!c) {
      const [again] = await db.select().from(adCampaigns).where(and(eq(adCampaigns.businessId, access.businessId), eq(adCampaigns.clientRequestId, requestId)));
      return reply.status(200).send({ campaign: { id: again!.id, status: again!.status }, duplicate: true });
    }
    await audit(db, req, { action: "ad.submitted", targetType: "ad", targetId: c.id, businessId: access.businessId, metadata: { budgetMinor: checked.budgetMinor, currency: d.currency, objective: d.objective, builder: "smart", confirmed: true } });
    await notify(db, await staffIds(), { type: "ops.ad_review", title: `Ad to review: ${access.business.name}`, link: "/admin/ads", dedupeKey: `ad-review:${c.id}` });
    return reply.status(201).send({ campaign: { id: c.id, status: c.status }, duplicate: false });
  });

  // ───────────── Signed conversion postback ─────────────

  await app.register(async (hook) => {
    hook.removeContentTypeParser("application/json");
    hook.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 8_192 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, JSON.parse(body as string)); } catch { done(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }), undefined); }
    });
    hook.post("/ads/conversions", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } }, schema: { tags: ["ads"], body: adConversionSchema } }, async (req, reply) => {
      const businessId = String(req.headers["x-vybe-business"] ?? "");
      const sig = String(req.headers["x-vybe-signature"] ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(businessId)) throw forbidden("Invalid signature");
      const [key] = await db.select().from(businessPostbackKeys).where(eq(businessPostbackKeys.businessId, businessId));
      if (!key) throw forbidden("Invalid signature");
      const expected = signPostback(decryptJson<{ secret: string }>(key.secretEnc).secret, (req as unknown as { rawBody: string }).rawBody);
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw forbidden("Invalid signature");
      if (!(await requireFlag(db, "conversion_tracking", null).then(() => true, () => false))) return reply.status(200).send({ accepted: false, reason: "Conversion tracking is switched off" });

      const v = req.body as z.infer<typeof adConversionSchema>;
      const [click] = await db.select({ k: adClicks, c: adCampaigns }).from(adClicks).innerJoin(adCampaigns, eq(adCampaigns.id, adClicks.campaignId)).where(eq(adClicks.clickId, v.clickId));
      if (!click || click.k.businessId !== businessId) throw notFound("Click");
      const { k, c } = click;
      if (v.currency !== c.currency) return reply.status(200).send({ accepted: false, reason: `Report amounts in the campaign currency (${c.currency})` });
      const occurredAt = new Date(v.occurredAt);
      const now = new Date();
      const day = iso(occurredAt > now ? now : occurredAt);

      if (v.event === "purchase") {
        const w = conversionWindowCheck(k.createdAt, occurredAt, c.attributionDays, now);
        if (!w.ok) return reply.status(200).send({ accepted: false, reason: w.reason });
        const inserted = await db.transaction(async (tx) => {
          const [row] = await tx.insert(adConversions).values({ campaignId: c.id, businessId, clickId: k.clickId, orderRef: v.orderRef, event: "purchase", amountMinor: v.amountMinor, currency: v.currency, countedMinor: v.amountMinor, occurredAt })
            .onConflictDoNothing().returning();
          if (!row) return false;
          await tx.update(adCampaigns).set({ conversions: sql`${adCampaigns.conversions} + 1`, conversionValueMinor: sql`${adCampaigns.conversionValueMinor} + ${v.amountMinor}` }).where(eq(adCampaigns.id, c.id));
          await tx.insert(adDaily).values({ campaignId: c.id, day, conversions: 1, conversionValueMinor: v.amountMinor })
            .onConflictDoUpdate({ target: [adDaily.campaignId, adDaily.day], set: { conversions: sql`${adDaily.conversions} + 1`, conversionValueMinor: sql`${adDaily.conversionValueMinor} + ${v.amountMinor}` } });
          return true;
        });
        return reply.status(200).send({ accepted: true, duplicate: !inserted, campaignId: c.id });
      }

      // Refund: reduce the counted value by at most what the purchase added; a full refund also removes the purchase from the count.
      const [orig] = await db.select().from(adConversions).where(and(eq(adConversions.businessId, businessId), eq(adConversions.orderRef, v.orderRef), eq(adConversions.event, "purchase")));
      if (!orig || orig.campaignId !== c.id) throw notFound("Order");
      const refund = Math.min(v.amountMinor, orig.amountMinor);
      const full = refund >= orig.amountMinor;
      const inserted = await db.transaction(async (tx) => {
        const [row] = await tx.insert(adConversions).values({ campaignId: c.id, businessId, clickId: k.clickId, orderRef: v.orderRef, event: "refund", amountMinor: v.amountMinor, currency: v.currency, countedMinor: -refund, occurredAt })
          .onConflictDoNothing().returning();
        if (!row) return false;
        await tx.update(adCampaigns).set({ conversions: sql`${adCampaigns.conversions} - ${full ? 1 : 0}`, conversionValueMinor: sql`${adCampaigns.conversionValueMinor} - ${refund}` }).where(eq(adCampaigns.id, c.id));
        await tx.insert(adDaily).values({ campaignId: c.id, day, conversions: full ? -1 : 0, conversionValueMinor: -refund })
          .onConflictDoUpdate({ target: [adDaily.campaignId, adDaily.day], set: { conversions: sql`${adDaily.conversions} - ${full ? 1 : 0}`, conversionValueMinor: sql`${adDaily.conversionValueMinor} - ${refund}` } });
        return true;
      });
      return reply.status(200).send({ accepted: true, duplicate: !inserted, refundedMinor: refund });
    });
  });

  // ───────────── Conversions report ─────────────

  app.get("/businesses/:id/conversions", { schema: { tags: ["ads"], params: idParam, querystring: z.object({ days: z.coerce.number().int().refine((n) => [7, 30, 90].includes(n)).default(30) }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "analytics.view");
    await requireFlag(db, "conversion_tracking", req.user ?? null);
    const since = new Date(Date.now() - req.query.days * 86_400_000);
    const camps = await db.select().from(adCampaigns).where(and(eq(adCampaigns.businessId, access.businessId), ne(adCampaigns.status, "rejected"))).orderBy(desc(adCampaigns.createdAt)).limit(100);
    const conv = await db.select().from(adConversions).where(and(eq(adConversions.businessId, access.businessId), gte(adConversions.occurredAt, since))).orderBy(asc(adConversions.occurredAt));
    const aff = await db.select().from(affiliateConversions).where(and(eq(affiliateConversions.businessId, access.businessId), gte(affiliateConversions.createdAt, since)));
    const daily = camps.length ? await db.select().from(adDaily).where(and(inArray(adDaily.campaignId, camps.map((c) => c.id)), gte(adDaily.day, iso(since)))) : [];

    // Totals per currency and source; refunds reduce value. Nothing is converted between currencies.
    const totals = new Map<string, { currency: string; adPurchases: number; adValueMinor: number; adRefundsMinor: number; affiliatePurchases: number; affiliateValueMinor: number; affiliateRefundsMinor: number; commissionMinor: number }>();
    const t = (cur: string) => totals.get(cur) ?? totals.set(cur, { currency: cur, adPurchases: 0, adValueMinor: 0, adRefundsMinor: 0, affiliatePurchases: 0, affiliateValueMinor: 0, affiliateRefundsMinor: 0, commissionMinor: 0 }).get(cur)!;
    for (const x of conv) { const r = t(x.currency); if (x.event === "purchase") { r.adPurchases++; r.adValueMinor += x.amountMinor; } else r.adRefundsMinor += -x.countedMinor; }
    for (const x of aff) { const r = t(x.currency); if (x.event === "purchase") { r.affiliatePurchases++; r.affiliateValueMinor += x.amountMinor; r.commissionMinor += x.commissionMinor; } else { r.affiliateRefundsMinor += x.amountMinor; r.commissionMinor -= x.commissionMinor; } }

    const byDay = new Map<string, { day: string; adPurchases: number; affiliatePurchases: number }>();
    const dayRow = (d: string) => byDay.get(d) ?? byDay.set(d, { day: d, adPurchases: 0, affiliatePurchases: 0 }).get(d)!;
    for (let i = req.query.days - 1; i >= 0; i--) dayRow(iso(new Date(Date.now() - i * 86_400_000)));
    for (const x of conv) if (x.event === "purchase") dayRow(iso(x.occurredAt)).adPurchases++;
    for (const x of aff) if (x.event === "purchase") dayRow(iso(x.createdAt)).affiliatePurchases++;

    return {
      days: req.query.days,
      note: CONVERSION_NOTE,
      postbackKey: await hasPostbackKey(access.businessId),
      totals: [...totals.values()],
      daily: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      campaigns: camps.map((c) => campaignRow(c, daily.filter((d) => d.campaignId === c.id))),
    };
  });
};

/** A campaign's results for Studio: counts are exact; rates only above the minimum volumes. */
export function campaignRow(c: AdCampaign, daily: { impressions: number; clicks: number; spentMilli: number; conversions: number; conversionValueMinor: number }[] = []) {
  const spentMinor = Math.floor(c.spentMilli / 1000);
  const inWindow = daily.reduce((a, d) => ({ impressions: a.impressions + d.impressions, clicks: a.clicks + d.clicks, spentMinor: a.spentMinor + Math.floor(d.spentMilli / 1000), conversions: a.conversions + d.conversions, valueMinor: a.valueMinor + d.conversionValueMinor }), { impressions: 0, clicks: 0, spentMinor: 0, conversions: 0, valueMinor: 0 });
  return {
    id: c.id, name: c.name, objective: c.objective, status: c.status, currency: c.currency, tracksConversions: c.objective === "conversions",
    impressions: c.impressions, clicks: c.clicks, conversions: c.conversions, conversionValueMinor: c.conversionValueMinor, spentMinor,
    metrics: campaignMetrics({ impressions: c.impressions, clicks: c.clicks, conversions: c.conversions, conversionValueMinor: c.conversionValueMinor, spentMinor }),
    window: inWindow,
  };
}

void businessMembers; void businesses;

/**
 * Shared live-event rules: loading, who moderates, who may watch, fallback playback and pinning.
 * Used by the live module (M7) and the live shopping module (X5).
 */
import { businessMembers, businesses, livePinEvents, liveEvents, videos, type Db, type LiveEvent } from "@vybe/db";
import { ageOn } from "@vybe/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { DomainError, ErrorCode, notFound } from "./errors";
import { mediaUrl } from "./media-url";
import { featurePolicy } from "./policy";
import type { AnyRequest } from "./session";
import { loadProducts } from "../modules/catalog/service";

export function liveAccess(db: Db) {
  async function loadEvent(id: string) {
    const [e] = await db.select().from(liveEvents).where(eq(liveEvents.id, id)).limit(1);
    if (!e) throw notFound("Live event");
    return e;
  }
  /** Team members with campaign or content rights moderate their business's events; staff can too. */
  async function isModerator(req: AnyRequest, e: LiveEvent) {
    const u = req.user;
    if (!u) return false;
    if (u.platformRole === "moderator" || u.platformRole === "admin") return true;
    const [m] = await db.select({ role: businessMembers.role }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, e.businessId), eq(businessMembers.userId, u.id), eq(businessMembers.status, "active"))).limit(1);
    return !!m && ["owner", "admin", "manager", "content_editor"].includes(m.role);
  }
  /** Viewing rules: business active, country policy, 18+ events need an adult viewer. */
  async function viewGate(req: AnyRequest, e: LiveEvent) {
    const [b] = await db.select().from(businesses).where(eq(businesses.id, e.businessId));
    if (!b || b.status !== "active") throw notFound("Live event");
    const u = req.user;
    if (u) {
      const p = await featurePolicy(db, "live", u.country, u.birthDate);
      if (!p.allowed) throw new DomainError(p.reason === "under_age" ? ErrorCode.AGE_RESTRICTED : ErrorCode.REGION_UNAVAILABLE, p.reason === "under_age" ? `Live events are for ${p.minAge}+ in your country.` : "Live events aren't available in your country yet.");
    }
    if (e.ageRestricted && (!u || ageOn(new Date(u.birthDate)) < 18)) {
      throw new DomainError(u ? ErrorCode.AGE_RESTRICTED : ErrorCode.UNAUTHENTICATED, u ? "This live event is 18+." : "Log in to watch this 18+ live event.");
    }
    return b;
  }
  /** The mock provider plays the business's latest public video (labelled "Simulated"). */
  async function fallbackPlayback(businessId: string) {
    const [v] = await db.select({ asset: videos.mediaAssetId }).from(videos)
      .where(and(eq(videos.businessId, businessId), eq(videos.status, "published"), eq(videos.moderationStatus, "approved"), eq(videos.visibility, "public")))
      .orderBy(desc(videos.publishedAt)).limit(1);
    return v ? mediaUrl(v.asset) : null;
  }
  /**
   * Replace the pinned products (in order). While the event is live, each change is recorded with the price and
   * availability at that moment, which the pin disclosure and the replay timeline use.
   */
  async function setPins(e: LiveEvent, productIds: string[], userId: string) {
    const now = new Date();
    await db.update(liveEvents).set({ pinnedProductIds: productIds, pinnedProductId: productIds[0] ?? null }).where(eq(liveEvents.id, e.id));
    if (e.status !== "live") return;
    const open = await db.select().from(livePinEvents).where(and(eq(livePinEvents.eventId, e.id), isNull(livePinEvents.unpinnedAt)));
    const gone = open.filter((o) => !productIds.includes(o.productId)).map((o) => o.id);
    if (gone.length) await db.update(livePinEvents).set({ unpinnedAt: now }).where(inArray(livePinEvents.id, gone));
    const added = productIds.filter((id) => !open.some((o) => o.productId === id));
    if (added.length) {
      const prods = await loadProducts(db, added, null);
      await db.insert(livePinEvents).values(prods.map((p) => ({
        eventId: e.id, productId: p.id, priceMinor: p.price?.min ?? null, currency: p.currency, available: p.availability.available, pinnedBy: userId, pinnedAt: now,
      })));
    }
  }
  /** Close every open pin when the event ends or is stopped. */
  async function closePins(eventId: string, at: Date) {
    await db.update(livePinEvents).set({ unpinnedAt: at }).where(and(eq(livePinEvents.eventId, eventId), isNull(livePinEvents.unpinnedAt)));
  }
  return { loadEvent, isModerator, viewGate, fallbackPlayback, setPins, closePins };
}

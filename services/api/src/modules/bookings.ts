/**
 * Appointments & booking (X2). Services become bookable in the business's time zone. A booking is created inside a
 * transaction holding a per-business advisory lock and re-checks the slot against opening hours, closures, notice and
 * every overlapping booking — so two people can't take the same time, even at the same instant.
 * No payment is taken on VYBE (deposits need a payment provider).
 */
import {
  bookings, businessClosures, businessHours, businessMembers, businesses, productVariants, products, userProfiles, type Booking, type Db,
} from "@vybe/db";
import {
  addDays, bookingActionCheck, bookingCancelSchema, bookingNoteSchema, bookingRescheduleSchema, bookingSettingsSchema, BOOKING_STATUS_LABELS,
  COUNTRY_TIME_ZONES, computeSlots, createBookingSchema, effectivePermissions, hhmm, isLateCancel, openingHoursSchema, supportReference, toOpeningHours, zonedParts,
  type BookingAction, type BookingStatus, type PermissionOverrides,
} from "@vybe/domain";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import { touchContact } from "./crm";
import { awardBookingPoints } from "./loyalty";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const ACTIVE: BookingStatus[] = ["requested", "confirmed"];
type Tx = Pick<Db, "select" | "insert" | "update" | "execute">;

/** Team members who manage bookings. */
const managesBookings = (perms: Set<string>) => perms.has("catalog.manage") || perms.has("inbox.reply");

async function bookingManagers(db: Pick<Db, "select">, businessId: string) {
  const rows = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.status, "active")));
  return rows.filter((m) => managesBookings(effectivePermissions(m.role, m.permissionOverrides as PermissionOverrides | null) as Set<string>)).map((m) => m.userId);
}

export async function businessTimeZone(db: Pick<Db, "select">, businessId: string) {
  const [b] = await db.select({ tz: businesses.timeZone, country: businesses.country }).from(businesses).where(eq(businesses.id, businessId));
  return b?.tz ?? COUNTRY_TIME_ZONES[b?.country ?? ""] ?? "UTC";
}

/** Slots for a service from `fromDay` (local) for `days` days. `ignoreBookingId` frees the slot being rescheduled. */
async function slotsFor(db: Tx, p: typeof products.$inferSelect, fromDay: string, days: number, now = Date.now(), ignoreBookingId?: string) {
  const tz = await businessTimeZone(db, p.businessId);
  const hours = await db.select().from(businessHours).where(eq(businessHours.businessId, p.businessId));
  const closures = await db.select().from(businessClosures).where(eq(businessClosures.businessId, p.businessId));
  const windowStart = new Date(Date.parse(`${fromDay}T00:00:00Z`) - 86_400_000);
  const windowEnd = new Date(Date.parse(`${fromDay}T00:00:00Z`) + (days + 1) * 86_400_000);
  const busy = await db.select({ id: bookings.id, startAt: bookings.startAt, endAt: bookings.endAt }).from(bookings)
    .where(and(eq(bookings.businessId, p.businessId), inArray(bookings.status, ACTIVE), lt(bookings.startAt, windowEnd), gt(bookings.endAt, windowStart)));
  return {
    tz,
    days: computeSlots({
      tz, fromDay, days, hours, closures: new Set(closures.map((c) => c.day)), durationMinutes: p.durationMinutes ?? 60, bufferMinutes: p.bufferMinutes,
      minNoticeHours: p.minNoticeHours, maxAdvanceDays: p.maxAdvanceDays,
      busy: busy.filter((b) => b.id !== ignoreBookingId).map((b) => ({ start: b.startAt.getTime(), end: b.endAt.getTime() })), now,
    }),
  };
}

/** The slot starting at `start` is still free and valid? (Called inside the locked transaction.) */
async function slotIsFree(db: Tx, p: typeof products.$inferSelect, start: Date, ignoreBookingId?: string) {
  const tz = await businessTimeZone(db, p.businessId);
  const day = zonedParts(start, tz).day;
  const { days } = await slotsFor(db, p, day, 1, Date.now(), ignoreBookingId);
  return days[0]!.slots.some((s) => Date.parse(s.start) === start.getTime());
}

export function bookingView(b: Booking, extra: { service: string; business: { id: string; name: string; slug: string }; customer?: { handle: string; displayName: string } | null; cancelHours: number }) {
  const local = zonedParts(b.startAt, b.timeZone);
  return {
    id: b.id, reference: b.reference, status: b.status, statusLabel: BOOKING_STATUS_LABELS[b.status as BookingStatus],
    startAt: b.startAt, endAt: b.endAt, timeZone: b.timeZone, localDay: local.day, localTime: hhmm(local.minute),
    priceMinor: b.priceMinor, currency: b.currency, customerNote: b.customerNote, businessNote: b.businessNote,
    cancelledBy: b.cancelledBy, cancelReason: b.cancelReason, lateCancel: b.lateCancel, completedAt: b.completedAt, createdAt: b.createdAt,
    service: extra.service, productId: b.productId, business: extra.business, customer: extra.customer ?? null, cancelHours: extra.cancelHours,
  };
}

/** Send confirmation/reminders a day ahead. Runs on the API's minute tick. */
export async function tickBookings(db: Db, now = new Date()) {
  const due = await db.select({ b: bookings, service: products.title, business: businesses.name }).from(bookings)
    .innerJoin(products, eq(products.id, bookings.productId)).innerJoin(businesses, eq(businesses.id, bookings.businessId))
    .where(and(eq(bookings.status, "confirmed"), isNull(bookings.reminderSentAt), gt(bookings.startAt, now), lte(bookings.startAt, new Date(now.getTime() + 24 * 3_600_000))));
  for (const { b, service, business } of due) {
    const local = zonedParts(b.startAt, b.timeZone);
    await notify(db, [b.customerId], {
      type: "booking.reminder", title: `Reminder: ${service} with ${business}`, body: `${local.day} at ${hhmm(local.minute)} (${b.timeZone.replace("_", " ")}).`,
      link: `/me/bookings/${b.id}`, dedupeKey: `booking:${b.id}:reminder`,
    });
    await db.update(bookings).set({ reminderSentAt: now }).where(eq(bookings.id, b.id));
  }
  return { reminded: due.length };
}

export const bookingRoutes: ModulePlugin = async (app, { db }) => {
  // ───────────── Business setup ─────────────

  app.get("/businesses/:id/opening-hours", { schema: { tags: ["bookings"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const hours = await db.select().from(businessHours).where(eq(businessHours.businessId, access.businessId)).orderBy(asc(businessHours.weekday), asc(businessHours.opensMinute));
    const closures = await db.select().from(businessClosures).where(and(eq(businessClosures.businessId, access.businessId), gte(businessClosures.day, new Date().toISOString().slice(0, 10)))).orderBy(asc(businessClosures.day));
    return {
      timeZone: await businessTimeZone(db, access.businessId),
      hours: hours.map((h) => ({ weekday: h.weekday, opens: hhmm(h.opensMinute), closes: hhmm(h.closesMinute) })),
      closures: closures.map((c) => ({ day: c.day, reason: c.reason ?? undefined })),
    };
  });

  app.put("/businesses/:id/opening-hours", { schema: { tags: ["bookings"], params: idParam, body: openingHoursSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "catalog.manage");
    await requireFlag(db, "bookings", req.user);
    const { timeZone, hours, closures } = req.body;
    await db.transaction(async (tx) => {
      await tx.update(businesses).set({ timeZone }).where(eq(businesses.id, access.businessId));
      await tx.delete(businessHours).where(eq(businessHours.businessId, access.businessId));
      if (hours.length) await tx.insert(businessHours).values(toOpeningHours(hours).map((h) => ({ ...h, businessId: access.businessId })));
      await tx.delete(businessClosures).where(eq(businessClosures.businessId, access.businessId));
      const uniq = [...new Map(closures.map((c) => [c.day, c])).values()];
      if (uniq.length) await tx.insert(businessClosures).values(uniq.map((c) => ({ businessId: access.businessId, day: c.day, reason: c.reason ?? null })));
    });
    await audit(db, req, { action: "bookings.hours_updated", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { timeZone, hours: hours.length, closures: closures.length } });
    return { ok: true };
  });

  app.put("/products/:id/booking-settings", { schema: { tags: ["bookings"], params: idParam, body: bookingSettingsSchema } }, async (req) => {
    const [p] = await db.select().from(products).where(eq(products.id, req.params.id));
    if (!p) throw notFound("Service");
    const access = await requireBusinessAccess(db, req, p.businessId, "catalog.manage");
    await requireFlag(db, "bookings", req.user);
    if (p.kind !== "service") throw invalid("Only services can be booked.");
    if (req.body.bookable) {
      const [h] = await db.select({ id: businessHours.id }).from(businessHours).where(eq(businessHours.businessId, p.businessId)).limit(1);
      if (!h) throw invalid("Set your opening hours first (Studio → Bookings).", [{ path: "bookable", message: "Opening hours needed" }]);
    }
    const [u] = await db.update(products).set(req.body).where(eq(products.id, p.id)).returning();
    await audit(db, req, { action: "bookings.settings_updated", targetType: "product", targetId: p.id, businessId: access.businessId, metadata: req.body });
    return { settings: { bookable: u!.bookable, bufferMinutes: u!.bufferMinutes, minNoticeHours: u!.minNoticeHours, maxAdvanceDays: u!.maxAdvanceDays, cancelHours: u!.cancelHours, autoConfirm: u!.autoConfirm } };
  });

  // ───────────── Customers ─────────────

  async function bookableService(id: string) {
    const [row] = await db.select({ p: products, status: businesses.status }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).where(eq(products.id, id));
    if (!row || row.p.kind !== "service" || row.p.status !== "active" || row.p.policyStatus !== "approved" || row.status !== "active") throw notFound("Service");
    if (!row.p.bookable) throw conflict("This service can't be booked online. Message the business to arrange a time.");
    return row.p;
  }

  app.get("/products/:id/slots", { schema: { tags: ["bookings"], params: idParam, querystring: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.coerce.number().int().min(1).max(14).default(7) }) } }, async (req) => {
    await requireFlag(db, "bookings", req.user);
    const p = await bookableService(req.params.id);
    const tz = await businessTimeZone(db, p.businessId);
    const today = zonedParts(Date.now(), tz).day;
    const from = req.query.from && req.query.from >= today ? req.query.from : today;
    if (from > addDays(today, p.maxAdvanceDays)) return { timeZone: tz, days: [], settings: { cancelHours: p.cancelHours, autoConfirm: p.autoConfirm, durationMinutes: p.durationMinutes } };
    const r = await slotsFor(db, p, from, req.query.days);
    return { timeZone: r.tz, days: r.days, settings: { cancelHours: p.cancelHours, autoConfirm: p.autoConfirm, durationMinutes: p.durationMinutes, maxAdvanceDays: p.maxAdvanceDays } };
  });

  app.post("/bookings", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["bookings"], body: createBookingSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "bookings", req.user);
    const { productId, variantId, startAt, note, idempotencyKey } = req.body;
    const [prior] = await db.select().from(bookings).where(and(eq(bookings.customerId, user.id), eq(bookings.idempotencyKey, idempotencyKey)));
    if (prior) return reply.status(200).send({ booking: await viewFor(prior, "customer") });
    const p = await bookableService(productId);
    const variants = await db.select().from(productVariants).where(and(eq(productVariants.productId, p.id), ne(productVariants.status, "archived"))).orderBy(asc(productVariants.position));
    const variant = variantId ? variants.find((v) => v.id === variantId) : variants[0];
    if (variantId && !variant) throw invalid("Choose one of this service's options.", [{ path: "variantId", message: "Unknown option" }]);
    const start = new Date(startAt);
    const end = new Date(start.getTime() + (p.durationMinutes ?? 60) * 60_000);
    const tz = await businessTimeZone(db, p.businessId);
    const created = await db.transaction(async (tx) => {
      // Serialise bookings per business; the slot is re-validated while holding the lock.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`booking:${p.businessId}`}))`);
      if (!(await slotIsFree(tx as unknown as Tx, p, start))) throw conflict("That time was just taken or isn't available. Choose another time.");
      const [b] = await tx.insert(bookings).values({
        reference: supportReference().replace("VB-", "BK-"), businessId: p.businessId, productId: p.id, variantId: variant?.id ?? null, customerId: user.id,
        startAt: start, endAt: end, timeZone: tz, status: p.autoConfirm ? "confirmed" : "requested", priceMinor: variant?.priceMinor ?? null, currency: p.currency,
        customerNote: note ?? null, idempotencyKey,
      }).returning();
      await touchContact(tx as unknown as Db, p.businessId, user.id, "booking", "customer");
      return b!;
    });
    const local = zonedParts(start, tz);
    const when = `${local.day} at ${hhmm(local.minute)}`;
    await notify(db, await bookingManagers(db, p.businessId), {
      type: "business.booking", title: created.status === "requested" ? `Booking request: ${p.title}` : `New booking: ${p.title}`, body: `${when} (${tz}) · ${created.reference}`,
      link: `/studio/${p.businessId}/bookings`, dedupeKey: `booking:${created.id}:new`,
    });
    await notify(db, [user.id], {
      type: "booking.created", title: created.status === "requested" ? `Request sent: ${p.title}` : `Booked: ${p.title}`,
      body: created.status === "requested" ? `${when}. The business will confirm.` : `${when}. Reference ${created.reference}.`, link: `/me/bookings/${created.id}`, dedupeKey: `booking:${created.id}:created`,
    });
    return reply.status(201).send({ booking: await viewFor(created, "customer") });
  });

  async function viewFor(b: Booking, side: "customer" | "business") {
    const [row] = await db.select({ service: products.title, cancelHours: products.cancelHours, bid: businesses.id, bname: businesses.name, bslug: businesses.slug, handle: userProfiles.handle, displayName: userProfiles.displayName })
      .from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).innerJoin(userProfiles, eq(userProfiles.userId, b.customerId)).where(eq(products.id, b.productId));
    return bookingView(b, {
      service: row!.service, cancelHours: row!.cancelHours, business: { id: row!.bid, name: row!.bname, slug: row!.bslug },
      customer: side === "business" ? { handle: row!.handle, displayName: row!.displayName } : null,
    });
  }

  /** Which side is the caller on? 404 for anyone else. */
  async function sideOf(req: AnyRequest, b: Booking): Promise<"customer" | "business"> {
    const user = requireUser(req);
    if (b.customerId === user.id) return "customer";
    const [m] = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, b.businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
    if (m && managesBookings(effectivePermissions(m.role, m.permissionOverrides as PermissionOverrides | null) as Set<string>)) return "business";
    throw notFound("Booking");
  }
  async function load(id: string) {
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!b) throw notFound("Booking");
    return b;
  }

  app.get("/me/bookings", { schema: { tags: ["bookings"], querystring: z.object({ when: z.enum(["upcoming", "past"]).default("upcoming") }) } }, async (req) => {
    const user = requireUser(req);
    const now = new Date();
    const rows = await db.select().from(bookings).where(and(eq(bookings.customerId, user.id),
      req.query.when === "upcoming" ? and(gte(bookings.endAt, now), inArray(bookings.status, ACTIVE)) : sql`(${bookings.endAt} < ${now} or ${bookings.status} not in ('requested','confirmed'))`))
      .orderBy(req.query.when === "upcoming" ? asc(bookings.startAt) : desc(bookings.startAt)).limit(100);
    return { data: await Promise.all(rows.map((b) => viewFor(b, "customer"))) };
  });

  app.get("/bookings/:id", { schema: { tags: ["bookings"], params: idParam } }, async (req) => {
    const b = await load(req.params.id);
    const side = await sideOf(req, b);
    const view = await viewFor(b, side);
    const actions = (["confirm", "decline", "cancel", "reschedule", "complete", "no_show"] as BookingAction[]).filter((a) => !bookingActionCheck(a, { status: b.status as BookingStatus, startAt: b.startAt }, side, view.cancelHours));
    return { booking: view, side, actions };
  });

  /** Calendar file (.ics) for the customer or the business. */
  app.get("/bookings/:id/ics", { schema: { tags: ["bookings"], params: idParam } }, async (req, reply) => {
    const b = await load(req.params.id);
    const side = await sideOf(req, b);
    const v = await viewFor(b, side);
    const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//VYBE//Bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      `UID:${b.id}@vybe`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(b.startAt)}`, `DTEND:${stamp(b.endAt)}`,
      `SUMMARY:${esc(`${v.service} — ${v.business.name}`)}`, `DESCRIPTION:${esc(`Booking ${b.reference}. Status: ${v.statusLabel}.`)}`,
      `STATUS:${b.status === "cancelled" || b.status === "declined" ? "CANCELLED" : b.status === "requested" ? "TENTATIVE" : "CONFIRMED"}`,
      "END:VEVENT", "END:VCALENDAR", "",
    ].join("\r\n");
    return reply.header("content-type", "text/calendar; charset=utf-8").header("content-disposition", `attachment; filename="${b.reference}.ics"`).send(ics);
  });

  async function act(req: AnyRequest, id: string, action: BookingAction, patch: (b: Booking, side: "customer" | "business") => Promise<Partial<typeof bookings.$inferInsert>>) {
    const b = await load(id);
    const side = await sideOf(req, b);
    const [p] = await db.select().from(products).where(eq(products.id, b.productId));
    const why = bookingActionCheck(action, { status: b.status as BookingStatus, startAt: b.startAt }, side, p!.cancelHours);
    if (why) throw conflict(why);
    const changes = await patch(b, side);
    const [u] = await db.update(bookings).set(changes).where(and(eq(bookings.id, b.id), eq(bookings.status, b.status), eq(bookings.startAt, b.startAt))).returning();
    if (!u) throw conflict("This booking changed. Reload and try again.");
    if (side === "business") await audit(db, req, { action: `booking.${action}`, targetType: "booking", targetId: b.id, businessId: b.businessId, metadata: { from: b.status, to: u.status } });
    const local = zonedParts(u.startAt, u.timeZone);
    const when = `${local.day} at ${hhmm(local.minute)}`;
    const text: Record<BookingAction, string> = {
      confirm: `Confirmed: ${p!.title} on ${when}`, decline: `Not available: ${p!.title} on ${when}`, cancel: `Cancelled: ${p!.title} on ${when}`,
      reschedule: `Moved: ${p!.title} is now ${when}`, complete: `Thanks for visiting — ${p!.title}`, no_show: `Marked as missed: ${p!.title}`,
    };
    if (side === "business") await notify(db, [u.customerId], { type: `booking.${action}`, title: text[action], body: u.businessNote ?? u.cancelReason ?? undefined, link: `/me/bookings/${u.id}`, dedupeKey: `booking:${u.id}:${action}:${Date.now()}` });
    else await notify(db, await bookingManagers(db, u.businessId), { type: "business.booking", title: `${text[action]} (by the customer)`, body: u.cancelReason ?? undefined, link: `/studio/${u.businessId}/bookings`, dedupeKey: `booking:${u.id}:${action}:${Date.now()}` });
    if (action === "complete") await awardBookingPoints(db, u);
    return { booking: await viewFor(u, side) };
  }

  app.post("/bookings/:id/confirm", { schema: { tags: ["bookings"], params: idParam, body: bookingNoteSchema } }, async (req) =>
    act(req, req.params.id, "confirm", async () => ({ status: "confirmed", businessNote: req.body.note ?? null })));
  app.post("/bookings/:id/decline", { schema: { tags: ["bookings"], params: idParam, body: bookingCancelSchema } }, async (req) =>
    act(req, req.params.id, "decline", async () => ({ status: "declined", cancelReason: req.body.reason, cancelledBy: "business" })));
  app.post("/bookings/:id/cancel", { schema: { tags: ["bookings"], params: idParam, body: bookingCancelSchema } }, async (req) =>
    act(req, req.params.id, "cancel", async (b, side) => {
      const [p] = await db.select({ cancelHours: products.cancelHours }).from(products).where(eq(products.id, b.productId));
      return { status: "cancelled", cancelReason: req.body.reason, cancelledBy: side, lateCancel: side === "customer" && isLateCancel(b.startAt, p!.cancelHours) };
    }));
  app.post("/bookings/:id/complete", { schema: { tags: ["bookings"], params: idParam } }, async (req) =>
    act(req, req.params.id, "complete", async () => ({ status: "completed", completedAt: new Date() })));
  app.post("/bookings/:id/no-show", { schema: { tags: ["bookings"], params: idParam } }, async (req) =>
    act(req, req.params.id, "no_show", async () => ({ status: "no_show" })));

  app.post("/bookings/:id/reschedule", { schema: { tags: ["bookings"], params: idParam, body: bookingRescheduleSchema } }, async (req) => {
    const b = await load(req.params.id);
    const side = await sideOf(req, b);
    const [p] = await db.select().from(products).where(eq(products.id, b.productId));
    const why = bookingActionCheck("reschedule", { status: b.status as BookingStatus, startAt: b.startAt }, side, p!.cancelHours);
    if (why) throw conflict(why);
    const start = new Date(req.body.startAt);
    const end = new Date(start.getTime() + (b.endAt.getTime() - b.startAt.getTime()));
    const u = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`booking:${b.businessId}`}))`);
      if (!(await slotIsFree(tx as unknown as Tx, p!, start, b.id))) throw conflict("That time isn't available. Choose another time.");
      const [row] = await tx.update(bookings).set({
        startAt: start, endAt: end, rescheduledFrom: b.startAt, reminderSentAt: null,
        status: side === "customer" && !p!.autoConfirm ? "requested" : b.status,
      }).where(and(eq(bookings.id, b.id), eq(bookings.startAt, b.startAt))).returning();
      if (!row) throw conflict("This booking changed. Reload and try again.");
      return row;
    });
    if (side === "business") await audit(db, req, { action: "booking.reschedule", targetType: "booking", targetId: b.id, businessId: b.businessId, metadata: { from: b.startAt, to: start } });
    const local = zonedParts(start, u.timeZone);
    const msg = { title: `Moved: ${p!.title} is now ${local.day} at ${hhmm(local.minute)}`, dedupeKey: `booking:${u.id}:reschedule:${Date.now()}` };
    if (side === "business") await notify(db, [u.customerId], { type: "booking.reschedule", ...msg, link: `/me/bookings/${u.id}` });
    else await notify(db, await bookingManagers(db, u.businessId), { type: "business.booking", ...msg, link: `/studio/${u.businessId}/bookings` });
    return { booking: await viewFor(u, side) };
  });

  // ───────────── Business calendar ─────────────

  app.get("/businesses/:id/bookings", { schema: { tags: ["bookings"], params: idParam, querystring: z.object({ view: z.enum(["upcoming", "requests", "past"]).default("upcoming") }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    if (!managesBookings(access.permissions as Set<string>)) throw notFound("Page");
    const now = new Date();
    const v = req.query.view;
    const rows = await db.select().from(bookings).where(and(eq(bookings.businessId, access.businessId),
      v === "requests" ? and(eq(bookings.status, "requested"), gte(bookings.startAt, now))
        : v === "upcoming" ? and(inArray(bookings.status, ACTIVE), gte(bookings.endAt, new Date(now.getTime() - 12 * 3_600_000)))
          : sql`((${bookings.startAt} < ${now} and ${bookings.status} <> 'requested') or ${bookings.status} in ('cancelled','declined','completed','no_show'))`))
      .orderBy(v === "past" ? desc(bookings.startAt) : asc(bookings.startAt)).limit(200);
    const [counts] = await db.select({ requests: sql<number>`count(*) filter (where ${bookings.status} = 'requested' and ${bookings.startAt} >= ${now})::int` }).from(bookings).where(eq(bookings.businessId, access.businessId));
    return { data: await Promise.all(rows.map((b) => viewFor(b, "business"))), counts: { requests: counts?.requests ?? 0 }, timeZone: await businessTimeZone(db, access.businessId) };
  });
};

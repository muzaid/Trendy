/**
 * Expansion X2 — bookings, CRM, loyalty, Growth Score, Business Passport and verified reviews.
 */
import {
  adCampaigns, adDaily, bookings, businesses, businessScoreSnapshots, crmFollowUps, ledgerEntries, moderationCases, notifications, products, users,
} from "@vybe/db";
import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { post } from "../src/lib/ledger";
import { tickBookings } from "../src/modules/bookings";
import { tickCrm } from "../src/modules/crm";
import { tickLoyalty } from "../src/modules/loyalty";
import { tickGrowth } from "../src/modules/passport";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const c = {} as Record<"layla" | "omar" | "jake" | "ben" | "maya" | "noor" | "sofia" | "mod", string>;
const ids = {} as Record<keyof typeof c, string>;
let saffron: string, northwind: string, svc: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;
const key = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;

beforeAll(async () => {
  ctx = await setup();
  const emails = {
    layla: "layla@saffronandsalt.example", omar: "omar@saffronandsalt.example", jake: "jake@northwindoutdoor.example", ben: "ben@example.com",
    maya: "maya@example.com", noor: "noor@example.com", sofia: "sofia@example.com", mod: "trust@vybe.example",
  };
  for (const [k, email] of Object.entries(emails)) {
    const r = await login(ctx.app, email);
    c[k as keyof typeof c] = r.cookie;
    ids[k as keyof typeof c] = r.me.id;
  }
  const bs = await db().select().from(businesses);
  saffron = bs.find((b) => b.slug === "saffron-and-salt")!.id;
  northwind = bs.find((b) => b.slug === "northwind-outdoor")!.id;
  svc = (await db().select().from(products).where(eq(products.kind, "service")))[0]!.id;
});
afterAll(async () => { await ctx?.close(); });

async function freeSlots(days = 14) {
  const r = await req("GET", `/products/${svc}/slots?days=${days}`);
  expect(r.statusCode).toBe(200);
  return r.json() as { timeZone: string; days: { day: string; slots: { start: string; label: string }[] }[] };
}

describe("bookings", () => {
  let bookingId: string;
  let slotStart: string;

  it("lists slots in the business's time zone, skipping closed days and short notice", async () => {
    const s = await freeSlots();
    expect(s.timeZone).toBe("Asia/Dubai");
    const sundays = s.days.filter((d) => new Date(`${d.day}T12:00:00Z`).getUTCDay() === 0);
    expect(sundays.length).toBeGreaterThan(0);
    expect(sundays.every((d) => d.slots.length === 0)).toBe(true);
    const first = s.days.flatMap((d) => d.slots)[0]!;
    expect(new Date(first.start).getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000); // 24 h notice
  });

  it("books once per idempotency key; the business confirms requests", async () => {
    const s = await freeSlots();
    // At least 3 days out, so it's outside the 48-hour change window.
    slotStart = s.days.flatMap((d) => d.slots).find((x) => Date.parse(x.start) > Date.now() + 72 * 3_600_000)!.start;
    const k = key();
    const a = await req("POST", "/bookings", c.ben, { productId: svc, startAt: slotStart, idempotencyKey: k, note: "First time!" });
    expect(a.statusCode).toBe(201);
    const b = a.json().booking;
    bookingId = b.id;
    expect(b).toMatchObject({ status: "requested", timeZone: "Asia/Dubai", currency: "AED" });
    expect(b.reference).toMatch(/^BK-/);
    const again = await req("POST", "/bookings", c.ben, { productId: svc, startAt: slotStart, idempotencyKey: k });
    expect(again.statusCode).toBe(200);
    expect(again.json().booking.id).toBe(bookingId);
    // The slot (and its buffer) disappears for everyone else.
    const after = await freeSlots();
    expect(after.days.flatMap((d) => d.slots).some((x) => x.start === slotStart)).toBe(false);
    expect((await req("POST", "/bookings", c.maya, { productId: svc, startAt: slotStart, idempotencyKey: key() })).statusCode).toBe(409);

    expect((await req("POST", `/bookings/${bookingId}/confirm`, c.ben, {})).statusCode).toBe(409);
    expect((await req("GET", `/bookings/${bookingId}`, c.jake)).statusCode).toBe(404);
    const ok = await req("POST", `/bookings/${bookingId}/confirm`, c.layla, { note: "See you then!" });
    expect(ok.json().booking.status).toBe("confirmed");
    const [n] = await db().select().from(notifications).where(and(eq(notifications.userId, ids.ben), eq(notifications.type, "booking.confirm")));
    expect(n).toBeTruthy();
  });

  it("only one of two simultaneous bookings for the same time succeeds", async () => {
    const s = await freeSlots();
    const t = s.days.flatMap((d) => d.slots).at(-1)!.start;
    const [x, y] = await Promise.all([
      req("POST", "/bookings", c.maya, { productId: svc, startAt: t, idempotencyKey: key() }),
      req("POST", "/bookings", c.sofia, { productId: svc, startAt: t, idempotencyKey: key() }),
    ]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([201, 409]);
  });

  it("rejects times outside the available slots", async () => {
    const midnight = new Date(Date.now() + 5 * 86_400_000);
    midnight.setUTCHours(20, 0, 0, 0); // 00:00 in Dubai — closed
    expect((await req("POST", "/bookings", c.maya, { productId: svc, startAt: midnight.toISOString(), idempotencyKey: key() })).statusCode).toBe(409);
  });

  it("reschedules (back to requested when the business confirms manually) and exports to calendars", async () => {
    const s = await freeSlots();
    const t = s.days.flatMap((d) => d.slots).find((x) => x.start !== slotStart && Date.parse(x.start) > Date.parse(slotStart) + 6 * 3_600_000)!.start;
    const r = await req("POST", `/bookings/${bookingId}/reschedule`, c.ben, { startAt: t });
    expect(r.statusCode).toBe(200);
    expect(r.json().booking.status).toBe("requested");
    const ics = await req("GET", `/bookings/${bookingId}/ics`, c.ben);
    expect(ics.headers["content-type"]).toMatch(/text\/calendar/);
    expect(ics.body).toContain("BEGIN:VEVENT");
    await req("POST", `/bookings/${bookingId}/confirm`, c.layla, {});
  });

  it("can't complete before the appointment; completing awards loyalty points to members", async () => {
    expect((await req("POST", `/bookings/${bookingId}/complete`, c.layla)).statusCode).toBe(409);
    expect((await req("POST", `/businesses/${saffron}/loyalty/join`, c.ben, { acceptTerms: true })).statusCode).toBe(201);
    await db().update(bookings).set({ startAt: new Date(Date.now() - 4 * 3_600_000), endAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(bookings.id, bookingId));
    expect((await req("POST", `/bookings/${bookingId}/complete`, c.layla)).json().booking.status).toBe("completed");
    const pub = (await req("GET", `/businesses/${saffron}/loyalty/public`, c.ben)).json();
    expect(pub.viewer.points).toBe(50);
  });

  it("customer cancellations inside the window are marked late; reminders go out a day ahead", async () => {
    const s = await freeSlots();
    const b = (await req("POST", "/bookings", c.maya, { productId: svc, startAt: s.days.flatMap((d) => d.slots)[0]!.start, idempotencyKey: key() })).json().booking;
    await req("POST", `/bookings/${b.id}/confirm`, c.layla, {});
    await db().update(bookings).set({ startAt: new Date(Date.now() + 10 * 3_600_000), endAt: new Date(Date.now() + 12 * 3_600_000) }).where(eq(bookings.id, b.id));
    expect((await tickBookings(db())).reminded).toBeGreaterThanOrEqual(1);
    expect((await tickBookings(db())).reminded).toBe(0);
    expect((await req("POST", `/bookings/${b.id}/reschedule`, c.maya, { startAt: s.days.flatMap((d) => d.slots)[1]!.start })).statusCode).toBe(409);
    const cx = await req("POST", `/bookings/${b.id}/cancel`, c.maya, { reason: "Feeling unwell" });
    expect(cx.json().booking).toMatchObject({ status: "cancelled", lateCancel: true, cancelledBy: "customer" });
  });

  it("validates opening hours and needs them before a service is bookable", async () => {
    expect((await req("PUT", `/businesses/${northwind}/opening-hours`, c.jake, { timeZone: "America/New_York", hours: [{ weekday: 1, opens: "17:00", closes: "09:00" }] })).statusCode).toBe(400);
    const s = (await req("POST", `/businesses/${northwind}/products`, c.jake, { title: "Boot fitting", currency: "USD", kind: "service", durationMinutes: 30, serviceLocation: "at_business", status: "active", variants: [{ title: "Standard", sku: "NW-FIT", price: "0" }] })).json().product;
    expect((await req("PUT", `/products/${s.id}/booking-settings`, c.jake, { bookable: true })).statusCode).toBe(400);
    expect((await req("PUT", `/businesses/${northwind}/opening-hours`, c.jake, { timeZone: "America/New_York", hours: [{ weekday: 1, opens: "09:00", closes: "17:00" }] })).statusCode).toBe(200);
    expect((await req("PUT", `/products/${s.id}/booking-settings`, c.jake, { bookable: true, minNoticeHours: 1 })).statusCode).toBe(200);
    expect((await req("GET", `/products/${s.id}/slots?days=8`)).json().days.some((d: { slots: unknown[] }) => d.slots.length > 0)).toBe(true);
  });
});

describe("CRM", () => {
  let benContact: string;

  it("builds contacts from interactions and never shows a customer's email", async () => {
    const r = await req("GET", `/businesses/${saffron}/customers`, c.layla);
    expect(r.statusCode).toBe(200);
    const ben = r.json().data.find((x: { handle: string | null }) => x.handle === "ben.outside");
    expect(ben).toMatchObject({ stage: "customer", vybeUser: true, email: null });
    benContact = ben.id;
    const detail = (await req("GET", `/businesses/${saffron}/customers/${benContact}`, c.layla)).json();
    expect(detail.activity.some((a: { kind: string }) => a.kind === "booking")).toBe(true);
    expect(detail.loyalty.balance).toBe(50);
  });

  it("is limited to team members who handle customers", async () => {
    expect((await req("GET", `/businesses/${saffron}/customers`, c.omar)).statusCode).toBe(403); // content editor
    expect((await req("GET", `/businesses/${northwind}/customers/${benContact}`, c.jake)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${saffron}/customers`, c.jake)).statusCode).toBe(404);
  });

  it("adds manual leads only with consent and a way to reach them", async () => {
    const base = { name: "Corporate events — Rami", stage: "lead", labels: ["events"] };
    expect((await req("POST", `/businesses/${saffron}/customers`, c.layla, { ...base, email: "rami@example.com" })).statusCode).toBe(400);
    expect((await req("POST", `/businesses/${saffron}/customers`, c.layla, { ...base, consent: true })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${saffron}/customers`, c.layla, { ...base, email: "rami@example.com", consent: true });
    expect(r.statusCode).toBe(201);
    expect(r.json().contact.email).toBe("rami@example.com");
  });

  it("notes, follow-ups with reminders, export and erase", async () => {
    expect((await req("POST", `/businesses/${saffron}/customers/${benContact}/notes`, c.layla, { body: "Loved the class; wants a vegetarian menu next time." })).statusCode).toBe(201);
    expect((await req("POST", `/businesses/${saffron}/customers/${benContact}/follow-ups`, c.layla, { dueAt: new Date(Date.now() + 3_600_000).toISOString(), assignedTo: ids.jake, note: "Send menu" })).statusCode).toBe(400);
    const f = await req("POST", `/businesses/${saffron}/customers/${benContact}/follow-ups`, c.layla, { dueAt: new Date(Date.now() + 120_000).toISOString(), assignedTo: ids.layla, note: "Send the vegetarian menu" });
    expect(f.statusCode).toBe(201);
    await db().update(crmFollowUps).set({ dueAt: new Date(Date.now() - 1000) }).where(eq(crmFollowUps.id, f.json().followUp.id));
    expect((await tickCrm(db())).reminded).toBeGreaterThanOrEqual(1);
    expect((await tickCrm(db())).reminded).toBe(0);

    const ex = await req("GET", `/businesses/${saffron}/customers/${benContact}/export`, c.layla);
    expect(ex.json().notes[0].body).toContain("vegetarian");
    expect((await req("DELETE", `/businesses/${saffron}/customers/${benContact}`, c.layla)).statusCode).toBe(204);
    const after = (await req("GET", `/businesses/${saffron}/customers/${benContact}`, c.layla)).json();
    expect(after.notes).toEqual([]);
    expect(after.followUps).toEqual([]);
    expect(after.contact.stage).toBe("inactive");
  });
});

describe("loyalty", () => {
  let memberCode: string;

  it("staff issue points by member code, within limits, once per request", async () => {
    const me = (await req("GET", "/me/loyalty", c.ben)).json().data[0];
    memberCode = me.memberCode;
    const rk = key();
    const a = await req("POST", `/businesses/${saffron}/loyalty/issue`, c.layla, { memberCode, reason: "visit", requestKey: rk });
    expect(a.json()).toMatchObject({ issued: 10, duplicate: false });
    expect((await req("POST", `/businesses/${saffron}/loyalty/issue`, c.layla, { memberCode, reason: "visit", requestKey: rk })).json().duplicate).toBe(true);
    expect((await req("POST", `/businesses/${saffron}/loyalty/issue`, c.layla, { memberCode, reason: "goodwill", points: 500, requestKey: key() })).statusCode).toBe(400);
    expect((await req("POST", `/businesses/${saffron}/loyalty/issue`, c.layla, { memberCode, reason: "visit", requestKey: key() })).statusCode).toBe(200);
    expect((await req("POST", `/businesses/${saffron}/loyalty/issue`, c.layla, { memberCode, reason: "visit", requestKey: key() })).statusCode).toBe(409); // daily limit 2
    expect((await req("POST", `/businesses/${saffron}/loyalty/issue`, c.ben, { memberCode, reason: "visit", requestKey: key() })).statusCode).toBe(404);
  });

  it("redeems rewards with a one-time code; tier and balance are enforced", async () => {
    const pub = (await req("GET", `/businesses/${saffron}/loyalty/public`, c.ben)).json();
    expect(pub.viewer.points).toBe(70);
    const dessert = pub.rewards.find((r: { title: string }) => r.title === "Free dessert");
    const chef = pub.rewards.find((r: { title: string }) => r.title === "Chef's table seat");
    const jar = pub.rewards.find((r: { title: string }) => r.title.startsWith("Za'atar"));
    expect((await req("POST", `/businesses/${saffron}/loyalty/redeem`, c.ben, { rewardId: chef.id, requestKey: key() })).statusCode).toBe(403); // needs Silver
    expect((await req("POST", `/businesses/${saffron}/loyalty/redeem`, c.ben, { rewardId: jar.id, requestKey: key() })).statusCode).toBe(409); // 90 > 70
    const rk = key();
    const r = await req("POST", `/businesses/${saffron}/loyalty/redeem`, c.ben, { rewardId: dessert.id, requestKey: rk });
    expect(r.statusCode).toBe(201);
    const code = r.json().redemption.code as string;
    expect((await req("POST", `/businesses/${saffron}/loyalty/redeem`, c.ben, { rewardId: dessert.id, requestKey: rk })).json().redemption.code).toBe(code);
    expect((await req("GET", `/businesses/${saffron}/loyalty/public`, c.ben)).json().viewer.points).toBe(30);

    const look = (await req("POST", `/businesses/${saffron}/loyalty/redemptions/lookup`, c.layla, { code })).json().redemption;
    expect(look.status).toBe("issued");
    expect((await req("POST", `/loyalty/redemptions/${look.id}/use`, c.layla)).statusCode).toBe(200);
    expect((await req("POST", `/loyalty/redemptions/${look.id}/use`, c.layla)).statusCode).toBe(409);
    expect((await req("POST", `/businesses/${northwind}/loyalty/redemptions/lookup`, c.jake, { code })).statusCode).toBe(404);
  });

  it("birthday points are given once a year to members who opted in", async () => {
    const today = new Date().toISOString().slice(5, 10);
    await db().update(users).set({ birthDate: `1990-${today}` }).where(eq(users.id, ids.ben));
    expect((await req("POST", `/businesses/${saffron}/loyalty/leave`, c.ben)).statusCode).toBe(200);
    expect((await req("POST", `/businesses/${saffron}/loyalty/join`, c.ben, { acceptTerms: true, birthdayOptIn: true })).statusCode).toBe(201);
    await tickLoyalty(db());
    await tickLoyalty(db());
    const bday = await db().select().from(ledgerEntries).where(and(eq(ledgerEntries.accountId, ids.ben), eq(ledgerEntries.kind, "birthday")));
    expect(bday).toHaveLength(1);
  });

  it("needs terms to join and an active program", async () => {
    expect((await req("POST", `/businesses/${saffron}/loyalty/join`, c.maya, {})).statusCode).toBe(400);
    expect((await req("POST", `/businesses/${northwind}/loyalty/join`, c.maya, { acceptTerms: true })).statusCode).toBe(404);
    expect((await req("POST", `/businesses/${saffron}/loyalty/join`, c.omar, { acceptTerms: true })).statusCode).toBe(403); // team member
  });
});

describe("Business Growth Score", () => {
  it("explains every factor and isn't changed by ad spend", async () => {
    const before = (await req("GET", `/businesses/${northwind}/growth-score`, c.jake)).json();
    expect(before.factors).toHaveLength(6);
    expect(before.note).toMatch(/paid promotion don't change it/);
    const [camp] = await db().select().from(adCampaigns).where(eq(adCampaigns.businessId, northwind));
    await db().insert(adDaily).values({ campaignId: camp!.id, day: new Date().toISOString().slice(0, 10), impressions: 100000, clicks: 5000, spentMilli: 99_000_000 }).onConflictDoNothing();
    const after = (await req("GET", `/businesses/${northwind}/growth-score`, c.jake)).json();
    expect(after.score).toBe(before.score);
    expect((await req("GET", `/businesses/${northwind}/growth-score`, c.ben)).statusCode).toBe(404);
  });

  it("records one snapshot per business per day", async () => {
    await tickGrowth(db());
    await tickGrowth(db());
    const snaps = await db().select().from(businessScoreSnapshots).where(eq(businessScoreSnapshots.businessId, saffron));
    expect(snaps).toHaveLength(1);
  });
});

describe("Business Passport and reviews", () => {
  it("shows the passport sections the business hasn't hidden", async () => {
    const p = (await req("GET", "/businesses/saffron-and-salt/passport")).json();
    expect(p.sections.reviews).toMatchObject({ count: 1, average: 5 });
    expect(p.sections.loyalty.name).toBe("Saffron Circle");
    expect(p.sections.verification.length).toBe(4);
    expect(p.hidden).toBeUndefined();
    expect((await req("PUT", `/businesses/${saffron}/passport`, c.layla, { hidden: ["verification"] })).statusCode).toBe(400);
    expect((await req("PUT", `/businesses/${saffron}/passport`, c.omar, { hidden: ["loyalty"] })).statusCode).toBe(403);
    expect((await req("PUT", `/businesses/${saffron}/passport`, c.layla, { hidden: ["loyalty"] })).statusCode).toBe(200);
    expect((await req("GET", "/businesses/saffron-and-salt/passport")).json().sections.loyalty).toBeUndefined();
    expect((await req("GET", "/businesses/saffron-and-salt/passport", c.layla)).json().hidden).toEqual(["loyalty"]);
    await req("PUT", `/businesses/${saffron}/passport`, c.layla, { hidden: [] });
  });

  it("past competitions show their real accepted-entry counts", async () => {
    const counts: number[] = [];
    for (const slug of ["saffron-and-salt", "northwind-outdoor", "pixel-forge", "lumen-skin-lab", "karachi-threads"]) {
      const p = (await req("GET", `/businesses/${slug}/passport`)).json();
      counts.push(...(p.sections.campaigns ?? []).map((c: { entries: number }) => c.entries));
    }
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.some((n) => n > 0)).toBe(true);
  });

  it("only verified interactions can be reviewed, once each", async () => {
    const reviewable = (await req("GET", "/me/reviewable", c.ben)).json().data;
    const booking = reviewable.find((x: { basisType: string }) => x.basisType === "booking");
    const reward = reviewable.find((x: { basisType: string }) => x.basisType === "loyalty_redemption");
    expect(booking && reward).toBeTruthy();
    const r = await req("POST", "/reviews", c.ben, { basisType: "booking", basisId: booking.basisId, rating: 4, body: "Great class, a bit long." });
    expect(r.json().review.status).toBe("visible");
    expect((await req("POST", "/reviews", c.ben, { basisType: "booking", basisId: booking.basisId, rating: 5 })).statusCode).toBe(409);
    expect((await req("POST", "/reviews", c.maya, { basisType: "booking", basisId: booking.basisId, rating: 1 })).statusCode).toBe(404);
    const [n] = await db().select().from(notifications).where(and(eq(notifications.userId, ids.layla), eq(notifications.type, "business.review"))).orderBy(desc(notifications.createdAt)).limit(1);
    expect(n?.title).toContain("4★");

    // Prohibited text is refused; flagged text is held for moderation instead of published.
    expect((await req("POST", "/reviews", c.ben, { basisType: "loyalty_redemption", basisId: reward.basisId, rating: 5, body: "Buy followers cheap at my link" })).statusCode).toBe(409);
    const held = await req("POST", "/reviews", c.ben, { basisType: "loyalty_redemption", basisId: reward.basisId, rating: 5, body: "Looks like a replica of the real thing" });
    expect(held.statusCode).toBe(201);
    expect(held.json().review.status).toBe("held");
    expect((await db().select().from(moderationCases).where(eq(moderationCases.targetId, held.json().review.id))).length).toBe(1);
    expect((await req("GET", `/businesses/${saffron}/reviews`)).json().data.some((x: { id: string }) => x.id === held.json().review.id)).toBe(false);
  });

  it("reviews can be reported and the business can reply", async () => {
    const list = (await req("GET", `/businesses/${saffron}/reviews`)).json().data;
    const benReview = list.find((x: { author: { handle: string } }) => x.author.handle === "ben.outside");
    expect(benReview.verified).toBe("Verified booking");
    expect((await req("POST", "/reports", c.maya, { targetType: "review", targetId: benReview.id, reason: "spam" })).statusCode).toBe(201);
    expect((await req("POST", `/reviews/${benReview.id}/reply`, c.jake, { reply: "Thanks!" })).statusCode).toBe(404);
    expect((await req("POST", `/reviews/${benReview.id}/reply`, c.layla, { reply: "Thank you Ben — we'll trim the intro next time." })).statusCode).toBe(200);
    const again = (await req("GET", `/businesses/${saffron}/reviews`)).json().data.find((x: { id: string }) => x.id === benReview.id);
    expect(again.businessReply).toContain("trim the intro");
  });
});

void post;

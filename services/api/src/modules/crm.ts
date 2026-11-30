/**
 * Business CRM (X2): one record per customer or lead, built from the inbox, bookings, loyalty and support cases,
 * plus manual leads (with the business confirming consent). Notes and follow-ups stay inside the business.
 * A VYBE customer's email or phone is never shown to the business — only what they chose to share in messages.
 */
import {
  bookings, businessMembers, conversations, crmContacts, crmFollowUps, crmNotes, loyaltyMembers, supportCases, userProfiles, type CrmContact, type Db,
} from "@vybe/db";
import {
  CRM_STAGES, crmContactCreateSchema, effectivePermissions, type PermissionOverrides, crmContactUpdateSchema, crmFollowUpSchema, crmFollowUpUpdateSchema, crmNoteSchema,
} from "@vybe/domain";
import { and, asc, desc, eq, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { balances } from "../lib/ledger";
import { notify } from "../lib/notify";
import { requireBusinessAccess } from "../lib/session";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const contactParam = z.object({ id: z.string().uuid(), contactId: z.string().uuid() });
type W = Pick<Db, "insert" | "update">;

/** Create or refresh the CRM record for a VYBE customer after an interaction. Never downgrades a customer to a lead. */
export async function touchContact(db: W, businessId: string, userId: string, source: string, stage: "lead" | "customer") {
  await db.insert(crmContacts).values({ businessId, userId, source, stage }).onConflictDoUpdate({
    target: [crmContacts.businessId, crmContacts.userId], targetWhere: sql`${crmContacts.userId} is not null`,
    set: { lastInteractionAt: new Date(), ...(stage === "customer" && { stage: "customer" }) },
  });
}

/** Bring contacts up to date from existing interactions (idempotent). */
async function syncContacts(db: Db, businessId: string) {
  const sources: [string, "lead" | "customer", string[]][] = [
    ["inbox", "lead", (await db.select({ u: conversations.userId }).from(conversations).where(eq(conversations.businessId, businessId))).map((r) => r.u)],
    ["booking", "customer", (await db.selectDistinct({ u: bookings.customerId }).from(bookings).where(eq(bookings.businessId, businessId))).map((r) => r.u)],
    ["loyalty", "customer", (await db.select({ u: loyaltyMembers.userId }).from(loyaltyMembers).where(eq(loyaltyMembers.businessId, businessId))).map((r) => r.u)],
    ["support", "lead", (await db.selectDistinct({ u: supportCases.openedBy }).from(supportCases).where(and(eq(supportCases.businessId, businessId), eq(supportCases.responsibility, "business")))).map((r) => r.u)],
  ];
  for (const [source, stage, users] of sources) {
    if (!users.length) continue;
    await db.insert(crmContacts).values(users.map((userId) => ({ businessId, userId, source, stage }))).onConflictDoNothing();
  }
}

export const crmRoutes: ModulePlugin = async (app, { db }) => {
  async function access(req: Parameters<typeof requireBusinessAccess>[1], businessId: string) {
    const a = await requireBusinessAccess(db, req, businessId);
    if (!a.permissions.has("inbox.reply")) throw forbidden("Your role can't see customer records.");
    await requireFlag(db, "crm", req.user ?? null);
    return a;
  }
  async function loadContact(businessId: string, contactId: string) {
    const [c] = await db.select().from(crmContacts).where(and(eq(crmContacts.id, contactId), eq(crmContacts.businessId, businessId)));
    if (!c) throw notFound("Contact");
    return c;
  }
  async function people(rows: CrmContact[]) {
    const ids = rows.map((r) => r.userId).filter((x): x is string => !!x);
    const profiles = ids.length ? await db.select({ userId: userProfiles.userId, handle: userProfiles.handle, displayName: userProfiles.displayName, avatarUrl: userProfiles.avatarUrl }).from(userProfiles).where(inArray(userProfiles.userId, ids)) : [];
    return rows.map((c) => {
      const p = profiles.find((x) => x.userId === c.userId);
      return {
        id: c.id, stage: c.stage, source: c.source, labels: c.labels, lastInteractionAt: c.lastInteractionAt, createdAt: c.createdAt,
        vybeUser: !!c.userId,
        name: p?.displayName ?? c.name ?? "Unknown", handle: p?.handle ?? null, avatarUrl: p?.avatarUrl ?? null,
        // Contact details only for leads the business added itself.
        email: c.userId ? null : c.email, phone: c.userId ? null : c.phone,
      };
    });
  }

  app.get("/businesses/:id/customers", { schema: { tags: ["crm"], params: idParam, querystring: z.object({ q: z.string().trim().max(60).optional(), stage: z.enum(CRM_STAGES).optional(), label: z.string().max(24).optional() }) } }, async (req) => {
    const a = await access(req, req.params.id);
    await syncContacts(db, a.businessId);
    const { q, stage, label } = req.query;
    const rows = await db.select({ c: crmContacts }).from(crmContacts).leftJoin(userProfiles, eq(userProfiles.userId, crmContacts.userId))
      .where(and(eq(crmContacts.businessId, a.businessId), stage ? eq(crmContacts.stage, stage) : undefined, label ? sql`${label} = any(${crmContacts.labels})` : undefined,
        q ? or(ilike(userProfiles.displayName, `%${q}%`), ilike(userProfiles.handle, `%${q}%`), ilike(crmContacts.name, `%${q}%`), ilike(crmContacts.email, `%${q}%`)) : undefined))
      .orderBy(desc(crmContacts.lastInteractionAt)).limit(300);
    const [counts] = await db.select({
      lead: sql<number>`count(*) filter (where ${crmContacts.stage} = 'lead')::int`, customer: sql<number>`count(*) filter (where ${crmContacts.stage} = 'customer')::int`,
      inactive: sql<number>`count(*) filter (where ${crmContacts.stage} = 'inactive')::int`,
    }).from(crmContacts).where(eq(crmContacts.businessId, a.businessId));
    const due = await db.select({ n: sql<number>`count(*)::int` }).from(crmFollowUps).where(and(eq(crmFollowUps.businessId, a.businessId), eq(crmFollowUps.status, "open"), lte(crmFollowUps.dueAt, new Date())));
    return { data: await people(rows.map((r) => r.c)), counts: { ...counts, followUpsDue: due[0]?.n ?? 0 } };
  });

  app.post("/businesses/:id/customers", { config: { rateLimit: { max: 60, timeWindow: "1 hour" } }, schema: { tags: ["crm"], params: idParam, body: crmContactCreateSchema } }, async (req, reply) => {
    const a = await access(req, req.params.id);
    const { name, email, phone, stage, labels } = req.body;
    if (!email && !phone) throw invalid("Add an email or a phone number.", [{ path: "email", message: "Email or phone required" }]);
    const [c] = await db.insert(crmContacts).values({ businessId: a.businessId, name, email: email ?? null, phone: phone ?? null, stage, labels, source: "manual", createdBy: req.user!.id }).returning();
    await audit(db, req, { action: "crm.contact_created", targetType: "crm_contact", targetId: c!.id, businessId: a.businessId });
    return reply.status(201).send({ contact: (await people([c!]))[0] });
  });

  app.get("/businesses/:id/customers/:contactId", { schema: { tags: ["crm"], params: contactParam } }, async (req) => {
    const a = await access(req, req.params.id);
    const c = await loadContact(a.businessId, req.params.contactId);
    const [notes, followUps] = await Promise.all([
      db.select({ n: crmNotes, author: userProfiles.displayName }).from(crmNotes).innerJoin(userProfiles, eq(userProfiles.userId, crmNotes.authorId)).where(eq(crmNotes.contactId, c.id)).orderBy(desc(crmNotes.createdAt)),
      db.select({ f: crmFollowUps, assignee: userProfiles.displayName }).from(crmFollowUps).innerJoin(userProfiles, eq(userProfiles.userId, crmFollowUps.assignedTo)).where(eq(crmFollowUps.contactId, c.id)).orderBy(asc(crmFollowUps.dueAt)),
    ]);
    let activity: { kind: string; label: string; at: Date; link: string }[] = [];
    let loyalty: { balance: number } | null = null;
    if (c.userId) {
      const [conv] = await db.select().from(conversations).where(and(eq(conversations.businessId, a.businessId), eq(conversations.userId, c.userId)));
      const bks = await db.select().from(bookings).where(and(eq(bookings.businessId, a.businessId), eq(bookings.customerId, c.userId))).orderBy(desc(bookings.startAt)).limit(10);
      const cases = await db.select().from(supportCases).where(and(eq(supportCases.businessId, a.businessId), eq(supportCases.openedBy, c.userId), eq(supportCases.responsibility, "business"))).orderBy(desc(supportCases.createdAt)).limit(10);
      const [member] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, a.businessId), eq(loyaltyMembers.userId, c.userId)));
      if (member) loyalty = { balance: (await balances(db, "loyalty_points", "user", c.userId, a.businessId)).PTS?.available ?? 0 };
      activity = [
        ...(conv ? [{ kind: "conversation", label: `Inbox conversation${conv.subject ? `: ${conv.subject}` : ""} (${conv.status})`, at: conv.lastMessageAt, link: `/studio/${a.businessId}/inbox?c=${conv.id}` }] : []),
        ...bks.map((b) => ({ kind: "booking", label: `Booking ${b.reference} (${b.status})`, at: b.startAt, link: `/studio/${a.businessId}/bookings` })),
        ...cases.map((s) => ({ kind: "support", label: `Support case ${s.reference}: ${s.subject} (${s.status.replace("_", " ")})`, at: s.createdAt, link: `/studio/${a.businessId}/support/${s.id}` })),
      ].sort((x, y) => y.at.getTime() - x.at.getTime());
    }
    return {
      contact: (await people([c]))[0],
      notes: notes.map(({ n, author }) => ({ id: n.id, body: n.body, author, authorId: n.authorId, createdAt: n.createdAt })),
      followUps: followUps.map(({ f, assignee }) => ({ id: f.id, note: f.note, dueAt: f.dueAt, status: f.status, assignee, assignedTo: f.assignedTo, completedAt: f.completedAt })),
      activity, loyalty,
      canManageData: a.permissions.has("business.settings.manage"),
    };
  });

  app.patch("/businesses/:id/customers/:contactId", { schema: { tags: ["crm"], params: contactParam, body: crmContactUpdateSchema } }, async (req) => {
    const a = await access(req, req.params.id);
    const c = await loadContact(a.businessId, req.params.contactId);
    const patch = { ...(req.body.stage && { stage: req.body.stage }), ...(req.body.labels && { labels: [...new Set(req.body.labels)] }) };
    const [u] = Object.keys(patch).length ? await db.update(crmContacts).set(patch).where(eq(crmContacts.id, c.id)).returning() : [c];
    return { contact: (await people([u!]))[0] };
  });

  app.post("/businesses/:id/customers/:contactId/notes", { schema: { tags: ["crm"], params: contactParam, body: crmNoteSchema } }, async (req, reply) => {
    const a = await access(req, req.params.id);
    const c = await loadContact(a.businessId, req.params.contactId);
    const [n] = await db.insert(crmNotes).values({ contactId: c.id, businessId: a.businessId, authorId: req.user!.id, body: req.body.body }).returning();
    return reply.status(201).send({ note: { id: n!.id, body: n!.body, createdAt: n!.createdAt } });
  });

  app.delete("/businesses/:id/customers/:contactId/notes/:noteId", { schema: { tags: ["crm"], params: contactParam.extend({ noteId: z.string().uuid() }) } }, async (req, reply) => {
    const a = await access(req, req.params.id);
    const [n] = await db.select().from(crmNotes).where(and(eq(crmNotes.id, req.params.noteId), eq(crmNotes.contactId, req.params.contactId), eq(crmNotes.businessId, a.businessId)));
    if (!n) throw notFound("Note");
    if (n.authorId !== req.user!.id && !a.permissions.has("business.settings.manage")) throw forbidden("Only the author or an admin can delete this note.");
    await db.delete(crmNotes).where(eq(crmNotes.id, n.id));
    return reply.status(204).send();
  });

  app.post("/businesses/:id/customers/:contactId/follow-ups", { schema: { tags: ["crm"], params: contactParam, body: crmFollowUpSchema } }, async (req, reply) => {
    const a = await access(req, req.params.id);
    const c = await loadContact(a.businessId, req.params.contactId);
    const [m] = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, a.businessId), eq(businessMembers.userId, req.body.assignedTo), eq(businessMembers.status, "active")));
    if (!m || !effectivePermissions(m.role, m.permissionOverrides as PermissionOverrides | null).has("inbox.reply")) throw invalid("Assign it to a team member who can reply to customers.", [{ path: "assignedTo", message: "Choose a team member" }]);
    const due = new Date(req.body.dueAt);
    if (due.getTime() < Date.now() - 60_000) throw invalid("Choose a time in the future.", [{ path: "dueAt", message: "Must be in the future" }]);
    const [f] = await db.insert(crmFollowUps).values({ contactId: c.id, businessId: a.businessId, assignedTo: req.body.assignedTo, dueAt: due, note: req.body.note, createdBy: req.user!.id }).returning();
    return reply.status(201).send({ followUp: { id: f!.id, dueAt: f!.dueAt, status: f!.status } });
  });

  app.patch("/businesses/:id/follow-ups/:followUpId", { schema: { tags: ["crm"], params: idParam.extend({ followUpId: z.string().uuid() }), body: crmFollowUpUpdateSchema } }, async (req) => {
    const a = await access(req, req.params.id);
    const [f] = await db.update(crmFollowUps).set({ status: req.body.status, completedAt: new Date() })
      .where(and(eq(crmFollowUps.id, req.params.followUpId), eq(crmFollowUps.businessId, a.businessId), eq(crmFollowUps.status, "open"))).returning();
    if (!f) throw conflict("This follow-up is already closed.");
    return { followUp: { id: f.id, status: f.status } };
  });

  app.get("/businesses/:id/follow-ups", { schema: { tags: ["crm"], params: idParam, querystring: z.object({ mine: z.coerce.boolean().default(false) }) } }, async (req) => {
    const a = await access(req, req.params.id);
    const rows = await db.select({ f: crmFollowUps, c: crmContacts, name: userProfiles.displayName }).from(crmFollowUps)
      .innerJoin(crmContacts, eq(crmContacts.id, crmFollowUps.contactId)).leftJoin(userProfiles, eq(userProfiles.userId, crmContacts.userId))
      .where(and(eq(crmFollowUps.businessId, a.businessId), eq(crmFollowUps.status, "open"), req.query.mine ? eq(crmFollowUps.assignedTo, req.user!.id) : undefined))
      .orderBy(asc(crmFollowUps.dueAt)).limit(200);
    return { data: rows.map(({ f, c, name }) => ({ id: f.id, note: f.note, dueAt: f.dueAt, overdue: f.dueAt < new Date(), contact: { id: c.id, name: name ?? c.name ?? "Unknown" } })) };
  });

  /** Everything the business holds about this contact (for a customer's data request). */
  app.get("/businesses/:id/customers/:contactId/export", { schema: { tags: ["crm"], params: contactParam } }, async (req) => {
    const a = await access(req, req.params.id);
    if (!a.permissions.has("business.settings.manage")) throw forbidden("Only owners and admins can export customer data.");
    const c = await loadContact(a.businessId, req.params.contactId);
    const notes = await db.select().from(crmNotes).where(eq(crmNotes.contactId, c.id));
    const followUps = await db.select().from(crmFollowUps).where(eq(crmFollowUps.contactId, c.id));
    await audit(db, req, { action: "crm.contact_exported", targetType: "crm_contact", targetId: c.id, businessId: a.businessId });
    return {
      exportedAt: new Date(), contact: (await people([c]))[0], stage: c.stage, labels: c.labels, source: c.source,
      notes: notes.map((n) => ({ body: n.body, createdAt: n.createdAt })), followUps: followUps.map((f) => ({ note: f.note, dueAt: f.dueAt, status: f.status })),
      note: "Messages, bookings and support cases are kept with those records and can be exported by the customer from their own account.",
    };
  });

  /** Erase the CRM record: notes, follow-ups, labels and any manually entered details. Transaction records (messages, bookings) are not deleted. */
  app.delete("/businesses/:id/customers/:contactId", { schema: { tags: ["crm"], params: contactParam } }, async (req, reply) => {
    const a = await access(req, req.params.id);
    if (!a.permissions.has("business.settings.manage")) throw forbidden("Only owners and admins can erase customer data.");
    const c = await loadContact(a.businessId, req.params.contactId);
    await db.transaction(async (tx) => {
      await tx.delete(crmNotes).where(eq(crmNotes.contactId, c.id));
      await tx.delete(crmFollowUps).where(eq(crmFollowUps.contactId, c.id));
      if (c.userId) await tx.update(crmContacts).set({ labels: [], stage: "inactive", name: null, email: null, phone: null }).where(eq(crmContacts.id, c.id));
      else await tx.delete(crmContacts).where(eq(crmContacts.id, c.id));
    });
    await audit(db, req, { action: "crm.contact_erased", targetType: "crm_contact", targetId: c.id, businessId: a.businessId });
    return reply.status(204).send();
  });
};

/** Remind assignees when follow-ups come due (once each). */
export async function tickCrm(db: Db, now = new Date()) {
  const due = await db.select({ f: crmFollowUps, c: crmContacts, name: userProfiles.displayName }).from(crmFollowUps)
    .innerJoin(crmContacts, eq(crmContacts.id, crmFollowUps.contactId)).leftJoin(userProfiles, eq(userProfiles.userId, crmContacts.userId))
    .where(and(eq(crmFollowUps.status, "open"), lte(crmFollowUps.dueAt, now), sql`${crmFollowUps.remindedAt} is null`));
  for (const { f, c, name } of due) {
    await notify(db, [f.assignedTo], {
      type: "business.follow_up", title: `Follow up with ${name ?? c.name ?? "a customer"}`, body: f.note,
      link: `/studio/${f.businessId}/customers/${c.id}`, dedupeKey: `crm:followup:${f.id}`,
    });
    await db.update(crmFollowUps).set({ remindedAt: now }).where(eq(crmFollowUps.id, f.id));
  }
  return { reminded: due.length };
}


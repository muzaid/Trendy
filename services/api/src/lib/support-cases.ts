import { supportCaseEvents, supportCases, type Db, type SupportCase } from "@vybe/db";
import { SUPPORT_CATEGORY_INFO, supportReference, type SupportCategory, type SupportLinkType } from "@vybe/domain";
import { and, eq, inArray } from "drizzle-orm";
import { conflict } from "./errors";
import { notify } from "./notify";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;
const HOUR = 3_600_000;

/**
 * Open a case that VYBE (not the business) handles, on someone's behalf — e.g. an appeal against a competition
 * disqualification, where the business made the decision and so can't review it impartially.
 */
export async function openPlatformCase(db: Tx, input: {
  openedBy: string; category: SupportCategory; subject: string; body: string; link: { type: SupportLinkType; id: string } | null; businessId: string | null; priority?: number;
}): Promise<SupportCase> {
  let c: SupportCase | undefined;
  for (let i = 0; i < 5 && !c; i++) {
    [c] = await db.insert(supportCases).values({
      reference: supportReference(), openedBy: input.openedBy, category: input.category, subject: input.subject, status: "open", responsibility: "platform",
      businessId: input.businessId, linkType: input.link?.type ?? null, linkId: input.link?.id ?? null, priority: input.priority ?? 2,
      respondBy: new Date(Date.now() + SUPPORT_CATEGORY_INFO[input.category].respondHours * HOUR),
    }).onConflictDoNothing({ target: supportCases.reference }).returning();
  }
  if (!c) throw conflict("Couldn't create the case. Try again.");
  await db.insert(supportCaseEvents).values({ caseId: c.id, actorUserId: input.openedBy, actorSide: "user", kind: "message", body: input.body, internal: false, fromStatus: "new", toStatus: "open" });
  await notify(db, [input.openedBy], { type: "message.support_update", title: `We received your case ${c.reference}`, body: "VYBE support will review it.", link: `/support/${c.id}`, dedupeKey: `support:${c.id}:c:opened` });
  return c;
}

/** Resolve a platform case from another module's decision (e.g. an appeal outcome), recording the resolution as an event. */
export async function resolvePlatformCase(db: Tx, caseId: string, actorId: string, resolution: string) {
  const [c] = await db.select().from(supportCases).where(eq(supportCases.id, caseId));
  if (!c) return;
  const [updated] = await db.update(supportCases).set({ status: "resolved", resolution, resolvedAt: new Date() })
    .where(and(eq(supportCases.id, caseId), inArray(supportCases.status, ["open", "awaiting_business", "awaiting_customer", "escalated"]))).returning();
  if (!updated) return;
  await db.insert(supportCaseEvents).values({ caseId, actorUserId: actorId, actorSide: "staff", kind: "resolve", body: resolution, internal: false, fromStatus: c.status, toStatus: "resolved" });
}

/**
 * Business verification levels (X1). Each level is a separate check with a named method, an expiry and a reviewer.
 * Contact: an emailed code to the business's contact address. Identity, registration, campaign: manual document review
 * by VYBE staff (no automated KYB vendor is connected). The legacy single badge (businesses.verification_status)
 * is kept in sync: "verified" means an active registration check.
 */
import { businessVerifications, businesses, mediaAssets, userProfiles, users, type BusinessVerification, type Db } from "@vybe/db";
import {
  activeLevels, legacyVerified, VERIFICATION_LEVEL_INFO, VERIFICATION_LEVELS, VERIFICATION_REVIEW_NOTE, verificationCodeSchema, verificationRequestSchema,
  verificationReviewSchema, verificationRevokeSchema, type VerificationLevel,
} from "@vybe/domain";
import { createHmac, randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { mediaUrl } from "../lib/media-url";
import { notify } from "../lib/notify";
import { requireBusinessAccess } from "../lib/session";
import { requireStaff } from "./admin";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;
const CODE_MINUTES = 30;
const MAX_CODE_ATTEMPTS = 5;
/** Re-verification can start this many days before a check expires. */
const RENEW_WINDOW_DAYS = 30;

type Tx = Pick<Db, "select" | "update">;

/** Keep the legacy summary column in step with the levels. Businesses with no level history keep their existing status. */
export async function syncLegacyStatus(db: Tx, businessId: string, now = new Date()) {
  const rows = await db.select().from(businessVerifications).where(and(eq(businessVerifications.businessId, businessId), eq(businessVerifications.level, "registration")))
    .orderBy(desc(businessVerifications.createdAt));
  if (!rows.length) return;
  const active = activeLevels(rows, now);
  const status = legacyVerified(active) ? "verified" : rows[0]!.status === "pending" ? "pending" : rows[0]!.status === "rejected" ? "rejected" : "unverified";
  await db.update(businesses).set({ verificationStatus: status }).where(eq(businesses.id, businessId));
}

/** Public: the checks a business currently holds, in plain words. */
export async function publicVerifications(db: Pick<Db, "select">, businessId: string, now = new Date()) {
  const rows = await db.select().from(businessVerifications).where(and(eq(businessVerifications.businessId, businessId), eq(businessVerifications.status, "verified")));
  const active = activeLevels(rows, now);
  return VERIFICATION_LEVELS.filter((l) => active.has(l)).map((level) => {
    const r = rows.find((x) => x.level === level && x.status === "verified")!;
    const info = VERIFICATION_LEVEL_INFO[level];
    return { level, label: info.label, verifies: info.verifies, doesNotVerify: info.doesNotVerify, method: r.method, verifiedAt: r.verifiedAt, expiresAt: r.expiresAt };
  });
}

/** Expire lapsed checks and warn owners 30 days ahead. Runs on the API's minute tick. */
export async function tickVerification(db: Db, now = new Date()) {
  const lapsed = await db.update(businessVerifications).set({ status: "expired" })
    .where(and(eq(businessVerifications.status, "verified"), lte(businessVerifications.expiresAt, now))).returning();
  for (const r of lapsed) {
    await syncLegacyStatus(db, r.businessId, now);
    const [b] = await db.select().from(businesses).where(eq(businesses.id, r.businessId));
    if (b) await notify(db, [b.ownerUserId], {
      type: "business.verification", title: `${VERIFICATION_LEVEL_INFO[r.level as VerificationLevel].label} has expired`,
      body: "Request it again from your verification page to keep the badge.", link: `/studio/${b.id}/verification`, dedupeKey: `verification:expired:${r.id}`,
    });
  }
  const soon = await db.select({ v: businessVerifications, owner: businesses.ownerUserId, name: businesses.name }).from(businessVerifications)
    .innerJoin(businesses, eq(businesses.id, businessVerifications.businessId))
    .where(and(eq(businessVerifications.status, "verified"), lte(businessVerifications.expiresAt, new Date(now.getTime() + RENEW_WINDOW_DAYS * DAY))));
  for (const { v, owner } of soon) {
    await notify(db, [owner], {
      type: "business.verification", title: `${VERIFICATION_LEVEL_INFO[v.level as VerificationLevel].label} expires soon`,
      body: "You can renew it now from your verification page.", link: `/studio/${v.businessId}/verification`, dedupeKey: `verification:expiring:${v.id}`,
    });
  }
  return { expired: lapsed.length };
}

export const verificationRoutes: ModulePlugin = async (app, { db, config, services }) => {
  const codeHash = (verificationId: string, code: string) => createHmac("sha256", config.sessionSecret).update(`bizverify:${verificationId}:${code}`).digest("hex");

  async function levelState(businessId: string, now = new Date()) {
    const rows = await db.select().from(businessVerifications).where(eq(businessVerifications.businessId, businessId)).orderBy(desc(businessVerifications.createdAt));
    const active = activeLevels(rows, now);
    return {
      rows, active,
      levels: VERIFICATION_LEVELS.map((level) => {
        const info = VERIFICATION_LEVEL_INFO[level];
        const latest = rows.find((r) => r.level === level);
        const current = rows.find((r) => r.level === level && r.status === "verified" && (!r.expiresAt || r.expiresAt > now));
        const pending = rows.find((r) => r.level === level && r.status === "pending");
        const missing = info.requires.filter((l) => !active.has(l));
        const renewable = !!current?.expiresAt && current.expiresAt.getTime() - now.getTime() < RENEW_WINDOW_DAYS * DAY;
        const blocked = pending ? "A request is already in progress." : current && !renewable ? "Already verified." : missing.length ? `Needs ${missing.map((l) => VERIFICATION_LEVEL_INFO[l].label.toLowerCase()).join(" and ")} first.` : null;
        return {
          level, label: info.label, verifies: info.verifies, doesNotVerify: info.doesNotVerify, method: info.method, validDays: info.validDays,
          status: current ? "verified" : pending ? "pending" : latest?.status === "verified" ? "expired" : (latest?.status ?? "none"),
          verifiedAt: current?.verifiedAt ?? null, expiresAt: current?.expiresAt ?? null,
          pending: pending ? { id: pending.id, createdAt: pending.createdAt, awaitingCode: pending.method === "email_code" } : null,
          lastDecision: latest && latest.reviewedAt ? { status: latest.status, note: latest.note, at: latest.reviewedAt } : null,
          canRequest: !blocked, blockedReason: blocked,
        };
      }),
    };
  }

  // ───────────── Business ─────────────

  app.get("/businesses/:id/verification", { schema: { tags: ["verification"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    await requireFlag(db, "verification_levels", req.user);
    const s = await levelState(access.businessId);
    return { levels: s.levels, reviewNote: VERIFICATION_REVIEW_NOTE, contactEmail: access.business.contactEmail };
  });

  app.post("/businesses/:id/verification", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["verification"], params: idParam, body: verificationRequestSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.settings.manage");
    await requireFlag(db, "verification_levels", req.user);
    if (access.business.status !== "active") throw conflict("Restricted or suspended businesses can't request verification. Contact support.");
    const input = req.body;
    const state = (await levelState(access.businessId)).levels.find((l) => l.level === input.level)!;
    if (!state.canRequest) throw conflict(state.blockedReason ?? "You can't request this check right now.");
    const user = req.user!;

    if (input.level === "contact") {
      if (!access.business.contactEmail) throw invalid("Add a contact email to your business profile first.", [{ path: "contactEmail", message: "Required" }]);
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const [row] = await db.insert(businessVerifications).values({
        businessId: access.businessId, level: "contact", method: "email_code", details: { email: access.business.contactEmail }, requestedBy: user.id,
        codeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
      }).returning();
      await db.update(businessVerifications).set({ codeHash: codeHash(row!.id, code) }).where(eq(businessVerifications.id, row!.id));
      await services.email.send({
        to: access.business.contactEmail, tag: "business-contact-verification",
        subject: `Your VYBE verification code for ${access.business.name}`,
        text: `Your code is ${code}. It expires in ${CODE_MINUTES} minutes. If you didn't request this, ignore this email.`,
        html: `<p>Your code to verify <strong>${access.business.name.replace(/[<>&"]/g, "")}</strong> on VYBE is:</p><p style="font-size:24px;letter-spacing:4px"><strong>${code}</strong></p><p>It expires in ${CODE_MINUTES} minutes. If you didn't request this, ignore this email.</p>`,
      });
      await audit(db, req, { action: "business.verification_requested", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { level: "contact" } });
      return reply.status(201).send({ verification: { id: row!.id, level: "contact", status: "pending", awaitingCode: true } });
    }

    const docs = "documentAssetIds" in input ? input.documentAssetIds : [];
    if (docs.length) {
      const assets = await db.select().from(mediaAssets).where(inArray(mediaAssets.id, docs));
      const ok = assets.length === new Set(docs).size && assets.every((a) => a.kind === "image" && a.status === "ready" && (a.ownerUserId === user.id || a.businessId === access.businessId));
      if (!ok) throw invalid("Upload the documents as images first.", [{ path: "documentAssetIds", message: "Upload images" }]);
    }
    if (input.level === "campaign" && access.business.competitionsFrozenAt) throw conflict("Competitions are frozen for this business, so it can't be cleared for campaigns and prizes. Contact support.");
    const { level, documentAssetIds: _d, ...details } = input as typeof input & { documentAssetIds?: string[] };
    void _d;
    const [row] = await db.insert(businessVerifications).values({
      businessId: access.businessId, level, method: "manual_document_review", details: details as Record<string, string>, documentAssetIds: docs, requestedBy: user.id,
    }).returning();
    await syncLegacyStatus(db, access.businessId);
    await audit(db, req, { action: "business.verification_requested", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { level } });
    return reply.status(201).send({ verification: { id: row!.id, level, status: "pending", awaitingCode: false } });
  });

  app.post("/businesses/:id/verification/contact/confirm", { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } }, schema: { tags: ["verification"], params: idParam, body: verificationCodeSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.settings.manage");
    const [row] = await db.select().from(businessVerifications)
      .where(and(eq(businessVerifications.businessId, access.businessId), eq(businessVerifications.level, "contact"), eq(businessVerifications.status, "pending")));
    if (!row) throw notFound("Pending contact check");
    if (!row.codeExpiresAt || row.codeExpiresAt < new Date() || row.codeAttempts >= MAX_CODE_ATTEMPTS) {
      await db.update(businessVerifications).set({ status: "rejected", note: "Code expired or too many attempts", reviewedAt: new Date() }).where(eq(businessVerifications.id, row.id));
      throw conflict("That code has expired. Request a new one.");
    }
    if (codeHash(row.id, req.body.code) !== row.codeHash) {
      await db.update(businessVerifications).set({ codeAttempts: sql`${businessVerifications.codeAttempts} + 1` }).where(eq(businessVerifications.id, row.id));
      throw invalid("That code isn't right.", [{ path: "code", message: `Check the email and try again (${MAX_CODE_ATTEMPTS - row.codeAttempts - 1} attempts left)` }]);
    }
    const now = new Date();
    await db.update(businessVerifications).set({
      status: "verified", verifiedAt: now, reviewedAt: now, expiresAt: new Date(now.getTime() + VERIFICATION_LEVEL_INFO.contact.validDays * DAY), codeHash: null,
    }).where(eq(businessVerifications.id, row.id));
    await audit(db, req, { action: "business.verification_verified", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { level: "contact", method: "email_code" } });
    return { levels: (await levelState(access.businessId)).levels };
  });

  // ───────────── VYBE staff ─────────────

  app.get("/admin/verification-requests", { schema: { tags: ["verification"], querystring: z.object({ status: z.enum(["pending", "verified", "rejected"]).default("pending") }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ v: businessVerifications, b: businesses, owner: userProfiles.displayName, ownerEmail: users.email }).from(businessVerifications)
      .innerJoin(businesses, eq(businesses.id, businessVerifications.businessId))
      .innerJoin(userProfiles, eq(userProfiles.userId, businesses.ownerUserId)).innerJoin(users, eq(users.id, businesses.ownerUserId))
      .where(and(eq(businessVerifications.status, req.query.status), req.query.status === "pending" ? sql`${businessVerifications.method} <> 'email_code'` : undefined))
      .orderBy(req.query.status === "pending" ? asc(businessVerifications.createdAt) : desc(businessVerifications.reviewedAt)).limit(200);
    const all = rows.length ? await db.select().from(businessVerifications).where(inArray(businessVerifications.businessId, [...new Set(rows.map((r) => r.b.id))])) : [];
    return {
      data: rows.map(({ v, b, owner, ownerEmail }) => ({
        id: v.id, level: v.level, label: VERIFICATION_LEVEL_INFO[v.level as VerificationLevel].label, status: v.status, method: v.method,
        details: v.details, documents: v.documentAssetIds.map((id) => ({ id, url: mediaUrl(id) })), note: v.note,
        createdAt: v.createdAt, reviewedAt: v.reviewedAt, expiresAt: v.expiresAt,
        business: { id: b.id, name: b.name, slug: b.slug, country: b.country, websiteUrl: b.websiteUrl, contactEmail: b.contactEmail, status: b.status, createdAt: b.createdAt, owner, ownerEmail },
        activeLevels: [...activeLevels(all.filter((x) => x.businessId === b.id))],
      })),
      reviewNote: VERIFICATION_REVIEW_NOTE,
    };
  });

  async function loadRequest(id: string) {
    const [v] = await db.select({ v: businessVerifications, b: businesses }).from(businessVerifications).innerJoin(businesses, eq(businesses.id, businessVerifications.businessId)).where(eq(businessVerifications.id, id));
    if (!v) throw notFound("Verification request");
    return v;
  }

  app.post("/admin/verification-requests/:id/review", { schema: { tags: ["verification"], params: idParam, body: verificationReviewSchema } }, async (req) => {
    const staff = requireStaff(req);
    const { v, b } = await loadRequest(req.params.id);
    if (v.status !== "pending" || v.method === "email_code") throw conflict("This request isn't waiting for review.");
    if (v.requestedBy === staff.id) throw conflict("You can't review your own business's request.");
    const info = VERIFICATION_LEVEL_INFO[v.level as VerificationLevel];
    const now = new Date();
    if (req.body.decision === "verified") {
      const active = activeLevels(await db.select().from(businessVerifications).where(eq(businessVerifications.businessId, b.id)), now);
      const missing = info.requires.filter((l) => !active.has(l));
      if (missing.length) throw conflict(`The business needs ${missing.join(", ")} verification first.`);
    }
    const [u] = await db.update(businessVerifications).set({
      status: req.body.decision, note: req.body.note, reviewedBy: staff.id, reviewedAt: now,
      ...(req.body.decision === "verified" && { verifiedAt: now, expiresAt: new Date(now.getTime() + info.validDays * DAY) }),
    }).where(and(eq(businessVerifications.id, v.id), eq(businessVerifications.status, "pending"))).returning();
    if (!u) throw conflict("Someone else reviewed this request.");
    await syncLegacyStatus(db, b.id, now);
    await audit(db, req, { action: `business.verification_${req.body.decision}`, targetType: "business", targetId: b.id, businessId: b.id, metadata: { level: v.level, note: req.body.note, requestId: v.id } });
    await notify(db, [b.ownerUserId], {
      type: "business.verification", title: req.body.decision === "verified" ? `${b.name}: ${info.label}` : `${b.name}: ${info.label.toLowerCase()} wasn't approved`,
      body: req.body.note, link: `/studio/${b.id}/verification`, dedupeKey: `verification:${v.id}:${req.body.decision}`,
    });
    return { verification: { id: u.id, status: u.status, expiresAt: u.expiresAt } };
  });

  app.post("/admin/verification-requests/:id/revoke", { schema: { tags: ["verification"], params: idParam, body: verificationRevokeSchema } }, async (req) => {
    const staff = requireStaff(req);
    const { v, b } = await loadRequest(req.params.id);
    if (v.status !== "verified") throw conflict("Only an active check can be revoked.");
    await db.update(businessVerifications).set({ status: "revoked", note: req.body.note, reviewedBy: staff.id, reviewedAt: new Date() }).where(eq(businessVerifications.id, v.id));
    await syncLegacyStatus(db, b.id);
    await audit(db, req, { action: "business.verification_revoked", targetType: "business", targetId: b.id, businessId: b.id, metadata: { level: v.level, note: req.body.note } });
    await notify(db, [b.ownerUserId], {
      type: "business.verification", title: `${b.name}: ${VERIFICATION_LEVEL_INFO[v.level as VerificationLevel].label.toLowerCase()} was removed`, body: req.body.note,
      link: `/studio/${b.id}/verification`, dedupeKey: `verification:${v.id}:revoked`,
    });
    return { ok: true };
  });
};

export type { BusinessVerification };

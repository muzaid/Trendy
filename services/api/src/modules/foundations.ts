/**
 * X1 foundations: feature flags, regional preferences (language, time zone) and content translation.
 */
import { businesses, comments, featureFlags, products, siteSettings, translationReports, translations, users, videos } from "@vybe/db";
import {
  FEATURE_FLAG_KEYS, FEATURE_FLAGS, flagUpdateSchema, isCompleteOrder, LAYOUT_LIST_KEYS, LAYOUT_LISTS, layoutOrderUpdateSchema, LOCALE_INFO, LOCALES, normalizeOrder,
  regionalPrefsSchema,
  translateSchema, translationReportSchema,
  type FeatureFlagKey, type LayoutList, type TranslatableSource,
} from "@vybe/domain";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound, unavailable } from "../lib/errors";
import { TranslationUnavailableError } from "../translation/free-providers";
import { clearFlagCache, evaluatedFlags, requireFlag } from "../lib/flags";
import { requireUser } from "../lib/session";
import { requireStaff } from "./admin";
import { isPublic } from "./catalog/service";
import { buildMe } from "./me-view";
import type { ModulePlugin } from "./types";
import { publicEligibility, videoSelect } from "./videos/query";

/** Shown next to every translation (by the provider that made it), so nobody mistakes it for the author's words. */
const TRANSLATION_LABELS: Record<string, string> = {
  mock: "Mock translation (development only — not a real translation)",
  mymemory: "Machine translation by MyMemory",
  libretranslate: "Machine translation by LibreTranslate",
};

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const foundationRoutes: ModulePlugin = async (app, { db, services }) => {
  // ───────────── Feature flags ─────────────

  /** Flags evaluated for the current viewer. Clients hide features that are off. */
  app.get("/flags", { schema: { tags: ["flags"] } }, async (req) => ({ flags: await evaluatedFlags(db, req.user) }));

  app.get("/admin/flags", { schema: { tags: ["flags"] } }, async (req) => {
    requireStaff(req);
    const rows = new Map((await db.select().from(featureFlags)).map((r) => [r.key, r]));
    return {
      data: FEATURE_FLAG_KEYS.map((key) => {
        const r = rows.get(key);
        return {
          key, label: FEATURE_FLAGS[key].label, description: FEATURE_FLAGS[key].description, default: FEATURE_FLAGS[key].default,
          override: r ? { state: r.state, percentage: r.percentage, countries: r.countries, reason: r.reason, updatedAt: r.updatedAt } : null,
        };
      }),
    };
  });

  app.put("/admin/flags/:key", { schema: { tags: ["flags"], params: z.object({ key: z.enum(FEATURE_FLAG_KEYS as [FeatureFlagKey, ...FeatureFlagKey[]]) }), body: flagUpdateSchema } }, async (req) => {
    const staff = requireStaff(req);
    if (staff.platformRole !== "admin") throw forbidden("Only admins can change feature flags.");
    const { state, percentage, countries, reason } = req.body;
    const values = { state, percentage: state === "percentage" ? percentage : 0, countries: countries?.length ? countries : null, reason, updatedBy: staff.id, updatedAt: new Date() };
    await db.insert(featureFlags).values({ key: req.params.key, ...values }).onConflictDoUpdate({ target: featureFlags.key, set: values });
    clearFlagCache();
    await audit(db, req, { action: "feature_flag.updated", targetType: "feature_flag", targetId: req.params.key, metadata: { ...values, updatedAt: undefined } });
    return { ok: true };
  });

  // ───────────── Layout: admin-ordered tabs ─────────────

  async function savedOrders() {
    const rows = await db.select().from(siteSettings).where(inArray(siteSettings.key, LAYOUT_LIST_KEYS.map((l) => LAYOUT_LISTS[l].setting)));
    return new Map(rows.map((r) => [r.key, r]));
  }

  /** Public: the order of the main navigation and of business profile tabs. */
  app.get("/layout", { schema: { tags: ["layout"] } }, async () => {
    const rows = await savedOrders();
    return Object.fromEntries(LAYOUT_LIST_KEYS.map((l) => [l, normalizeOrder(l, rows.get(LAYOUT_LISTS[l].setting)?.value)]));
  });

  app.get("/admin/layout", { schema: { tags: ["layout"] } }, async (req) => {
    requireStaff(req);
    const rows = await savedOrders();
    return {
      data: LAYOUT_LIST_KEYS.map((l) => {
        const r = rows.get(LAYOUT_LISTS[l].setting);
        return {
          key: l, title: LAYOUT_LISTS[l].title, help: LAYOUT_LISTS[l].help, labels: LAYOUT_LISTS[l].items,
          order: normalizeOrder(l, r?.value), override: r ? { reason: r.reason, updatedAt: r.updatedAt } : null,
        };
      }),
    };
  });

  app.put("/admin/layout/:list", { schema: { tags: ["layout"], params: z.object({ list: z.enum(LAYOUT_LIST_KEYS as [LayoutList, ...LayoutList[]]) }), body: layoutOrderUpdateSchema } }, async (req) => {
    const staff = requireStaff(req);
    if (staff.platformRole !== "admin") throw forbidden("Only admins can change the tab order.");
    const { list } = req.params;
    const { order, reason } = req.body;
    if (!isCompleteOrder(list, order)) throw invalid("Include every tab exactly once.");
    const key = LAYOUT_LISTS[list].setting;
    const values = { value: order, reason, updatedBy: staff.id, updatedAt: new Date() };
    await db.insert(siteSettings).values({ key, ...values }).onConflictDoUpdate({ target: siteSettings.key, set: values });
    await audit(db, req, { action: "site_setting.updated", targetType: "site_setting", targetId: key, metadata: { order, reason } });
    return { order };
  });

  // ───────────── Language & time zone ─────────────

  app.get("/locales", { schema: { tags: ["i18n"] } }, async () => ({
    data: LOCALES.map((code) => ({ code, ...LOCALE_INFO[code] })),
    translation: { available: services.translation.available, label: services.translation.label },
  }));

  app.patch("/me/regional", { schema: { tags: ["i18n"], body: regionalPrefsSchema } }, async (req) => {
    const user = requireUser(req);
    const { locale, timeZone } = req.body;
    if (locale && locale !== "en") await requireFlag(db, "interface_languages", req.user);
    const patch = { ...(locale !== undefined && { locale }), ...(timeZone !== undefined && { timeZone }) };
    if (Object.keys(patch).length) await db.update(users).set(patch).where(eq(users.id, user.id));
    return { user: await buildMe(db, user.id) };
  });

  // ───────────── Content translation ─────────────

  /** The source text, but only if this viewer is allowed to see it. */
  async function sourceText(type: TranslatableSource, id: string, req: Parameters<typeof requireUser>[0]): Promise<string | null> {
    const viewer = req.user ?? null;
    switch (type) {
      case "video_caption": {
        const [r] = await videoSelect(db).where(and(eq(videos.id, id), publicEligibility(viewer, viewer?.country ?? null))).limit(1);
        return r?.v.caption || null;
      }
      case "comment": {
        const [c] = await db.select({ body: comments.body, videoId: comments.videoId, status: comments.status }).from(comments).where(eq(comments.id, id));
        if (!c || c.status !== "visible") return null;
        const [v] = await videoSelect(db).where(and(eq(videos.id, c.videoId), publicEligibility(viewer, viewer?.country ?? null))).limit(1);
        return v ? c.body : null;
      }
      case "product_description": {
        const [p] = await db.select({ p: products, status: businesses.status }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).where(eq(products.id, id));
        return p && isPublic(p.p, p.status) ? p.p.description || null : null;
      }
      case "business_description": {
        const [b] = await db.select({ description: businesses.description, status: businesses.status }).from(businesses).where(eq(businesses.id, id));
        return b && b.status === "active" ? b.description || null : null;
      }
    }
  }

  app.post("/translations", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["i18n"], body: translateSchema } }, async (req) => {
    await requireFlag(db, "content_translation", req.user);
    const { sourceType, sourceId, target } = req.body;
    const text = await sourceText(sourceType, sourceId, req);
    if (!text) throw notFound("Content");
    const provider = services.translation;
    if (!provider.available) return { translation: null, unavailable: { label: provider.label } };
    const hash = sha(text);
    const [cached] = await db.select().from(translations).where(and(
      eq(translations.sourceType, sourceType), eq(translations.sourceId, sourceId), eq(translations.targetLang, target), eq(translations.sourceHash, hash),
    ));
    const row = cached ?? (await (async () => {
      let out: Awaited<ReturnType<typeof provider.translate>>;
      try {
        out = await provider.translate(text, target);
      } catch (e) {
        // A free service can be down or over its daily limit: say so instead of failing with a server error.
        if (e instanceof TranslationUnavailableError) throw unavailable(e.message);
        throw e;
      }
      const [ins] = await db.insert(translations).values({
        sourceType, sourceId, sourceHash: hash, sourceLang: out.sourceLang, targetLang: target, text: out.text, provider: provider.id, machine: true,
      }).onConflictDoNothing().returning();
      if (ins) return ins;
      const [again] = await db.select().from(translations).where(and(eq(translations.sourceType, sourceType), eq(translations.sourceId, sourceId), eq(translations.targetLang, target), eq(translations.sourceHash, hash)));
      return again!;
    })());
    return {
      translation: {
        id: row.id, text: row.text, targetLang: row.targetLang, sourceLang: row.sourceLang, machine: row.machine, provider: row.provider,
        // Always shown next to the text.
        label: TRANSLATION_LABELS[row.provider] ?? "Machine translation",
        original: text,
      },
    };
  });

  app.post("/translations/:id/report", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["i18n"], params: z.object({ id: z.string().uuid() }), body: translationReportSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const [t] = await db.select({ id: translations.id }).from(translations).where(eq(translations.id, req.params.id));
    if (!t) throw notFound("Translation");
    const [r] = await db.insert(translationReports).values({ translationId: t.id, userId: user.id, reason: req.body.reason, suggestion: req.body.suggestion ?? null })
      .onConflictDoNothing().returning({ id: translationReports.id });
    if (!r) throw conflict("You've already reported this translation.");
    return reply.status(201).send({ ok: true });
  });
};

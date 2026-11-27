import { categories, countries, regions } from "@vybe/db";
import { asc, eq } from "drizzle-orm";
import type { ModulePlugin } from "./types";

export const taxonomyRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/categories", { schema: { tags: ["taxonomy"] } }, async (_req, reply) => {
    reply.header("cache-control", "public, max-age=300");
    const rows = await db.select().from(categories).orderBy(asc(categories.sortOrder));
    return { data: rows.map(({ id, slug, name, icon, restricted }) => ({ id, slug, name, icon, restricted })) };
  });

  app.get("/countries", { schema: { tags: ["taxonomy"] } }, async (_req, reply) => {
    reply.header("cache-control", "public, max-age=300");
    const [cs, rs] = await Promise.all([
      db.select().from(countries).where(eq(countries.enabled, true)).orderBy(asc(countries.name)),
      db.select().from(regions).orderBy(asc(regions.name)),
    ]);
    return {
      data: cs.map((c) => ({
        code: c.code,
        name: c.name,
        currency: c.currency,
        regionLabel: c.regionLabel,
        regions: rs.filter((r) => r.countryCode === c.code).map((r) => ({ id: r.id, code: r.code, name: r.name })),
      })),
    };
  });
};

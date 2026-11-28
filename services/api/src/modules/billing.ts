import { adCampaigns, adDaily } from "@vybe/db";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { requireBusinessAccess } from "../lib/session";
import type { ModulePlugin } from "./types";

/**
 * Billing (v1): monthly ad-spend statements built from delivery records. No payment provider is connected, so
 * nothing is charged — statements are marked "not charged" until billing goes live (see docs/integrations.md).
 */
export const billingRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/businesses/:id/billing", { schema: { tags: ["billing"], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.billing.manage");
    const campaigns = await db.select().from(adCampaigns).where(eq(adCampaigns.businessId, access.businessId));
    const days = campaigns.length ? await db.select().from(adDaily).where(inArray(adDaily.campaignId, campaigns.map((c) => c.id))).orderBy(asc(adDaily.day)) : [];
    const statements = new Map<string, { month: string; currency: string; lines: Map<string, { campaignId: string; name: string; impressions: number; clicks: number; spentMilli: number }> }>();
    for (const d of days) {
      const c = campaigns.find((x) => x.id === d.campaignId)!;
      const month = d.day.slice(0, 7);
      const key = `${month}:${c.currency}`;
      const st = statements.get(key) ?? { month, currency: c.currency, lines: new Map() };
      const line = st.lines.get(c.id) ?? { campaignId: c.id, name: c.name, impressions: 0, clicks: 0, spentMilli: 0 };
      line.impressions += d.impressions; line.clicks += d.clicks; line.spentMilli += d.spentMilli;
      st.lines.set(c.id, line);
      statements.set(key, st);
    }
    const current = new Date().toISOString().slice(0, 7);
    return {
      plan: { name: "Preview", description: "All features are free while VYBE is in preview. Paid plans will be announced before any charge." },
      paymentProvider: { connected: false, note: "No payment method can be added yet. Ad spend is tracked but not charged." },
      statements: [...statements.values()].sort((a, b) => b.month.localeCompare(a.month)).map((s) => {
        const lines = [...s.lines.values()].map((l) => ({ ...l, spentMinor: Math.floor(l.spentMilli / 1000) }));
        return {
          id: `${s.month}-${s.currency}`, month: s.month, currency: s.currency, status: s.month === current ? "open" : "not_charged",
          totalMinor: lines.reduce((n, l) => n + l.spentMinor, 0), impressions: lines.reduce((n, l) => n + l.impressions, 0), lines,
        };
      }),
    };
  });

};

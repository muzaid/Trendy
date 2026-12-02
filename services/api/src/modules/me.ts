import { auditLogs, businessMembers, businesses, competitionEntries, competitions, userProfiles, users } from "@vybe/db";
import { accountTypeSchema, updateProfileSchema } from "@vybe/domain";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { conflict, notFound } from "../lib/errors";
import { requireUser } from "../lib/session";
import { buildMe, invitationsFor } from "./me-view";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });

export const meRoutes: ModulePlugin = async (app, { db }) => {
  app.patch("/me/profile", { schema: { tags: ["me"], body: updateProfileSchema } }, async (req) => {
    const user = requireUser(req);
    const patch = req.body;
    if (Object.keys(patch).length > 0) await db.update(userProfiles).set(patch).where(eq(userProfiles.userId, user.id));
    return { user: await buildMe(db, user.id) };
  });

  /**
   * Switch between a personal and a business account. Personal → business needs no open competition entries
   * (business accounts can't compete); business → personal needs no businesses owned (personal accounts don't run one).
   */
  app.put("/me/account-type", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["me"], body: accountTypeSchema } }, async (req) => {
    const user = requireUser(req);
    const to = req.body.accountType;
    if (to !== user.accountType) {
      if (to === "business") {
        const [open] = await db.select({ id: competitionEntries.id }).from(competitionEntries)
          .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
          .where(and(eq(competitionEntries.userId, user.id), inArray(competitionEntries.status, ["submitted", "under_review", "accepted"]),
            inArray(competitions.status, ["scheduled", "active", "submission_closed", "judging"]))).limit(1);
        if (open) throw conflict("You have entries in competitions that haven't finished. Withdraw them or wait for the results, then switch.");
      } else {
        const [owned] = await db.select({ id: businesses.id }).from(businesses)
          .where(and(eq(businesses.ownerUserId, user.id), ne(businesses.status, "closed"))).limit(1);
        if (owned) throw conflict("You own a business. Transfer or close it before switching to a personal account.");
      }
      await db.update(users).set({ accountType: to }).where(eq(users.id, user.id));
      await db.insert(auditLogs).values({ actorId: user.id, action: "account.type_changed", targetType: "user", targetId: user.id, metadata: { from: user.accountType, to } });
    }
    return { user: await buildMe(db, user.id) };
  });

  app.get("/me/invitations", { schema: { tags: ["me"] } }, async (req) => {
    const user = requireUser(req);
    return { data: await invitationsFor(db, user.id) };
  });

  for (const action of ["accept", "decline"] as const) {
    app.post(`/me/invitations/:id/${action}`, { schema: { tags: ["me"], params: idParam } }, async (req) => {
      const user = requireUser(req);
      const [invite] = await db
        .select()
        .from(businessMembers)
        .where(and(eq(businessMembers.id, req.params.id), eq(businessMembers.userId, user.id), eq(businessMembers.status, "invited")))
        .limit(1);
      if (!invite) throw notFound("Invitation");
      await db.transaction(async (tx) => {
        await tx
          .update(businessMembers)
          .set(action === "accept" ? { status: "active", acceptedAt: new Date() } : { status: "removed" })
          .where(eq(businessMembers.id, invite.id));
        await tx.insert(auditLogs).values({
          actorId: user.id, businessId: invite.businessId, action: `member.invitation_${action}ed`,
          targetType: "business_member", targetId: invite.id, metadata: { role: invite.role }, requestId: req.id,
        });
      });
      return { user: await buildMe(db, user.id) };
    });
  }
};

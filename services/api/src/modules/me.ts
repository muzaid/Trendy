import { auditLogs, businessMembers, userProfiles } from "@vybe/db";
import { updateProfileSchema } from "@vybe/domain";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { notFound } from "../lib/errors";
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

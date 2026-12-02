import { businessMembers, businesses, userProfiles, users, type Db } from "@vybe/db";
import { evaluateAccountAgeGate, effectivePermissions, type PermissionOverrides } from "@vybe/domain";
import { and, eq } from "drizzle-orm";
import { notFound } from "../lib/errors";

/** The authenticated user's view of themselves. Never includes password hash or session data. */
export async function buildMe(db: Db, userId: string) {
  const [row] = await db
    .select({ user: users, profile: userProfiles })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) throw notFound("User");

  const memberships = await db
    .select({ member: businessMembers, business: businesses })
    .from(businessMembers)
    .innerJoin(businesses, eq(businesses.id, businessMembers.businessId))
    .where(eq(businessMembers.userId, userId));

  const gate = evaluateAccountAgeGate(new Date(row.user.birthDate), row.user.country);

  return {
    id: row.user.id,
    email: row.user.email,
    emailVerified: row.user.emailVerifiedAt !== null,
    country: row.user.country,
    locale: row.user.locale,
    timeZone: row.user.timeZone,
    platformRole: row.user.platformRole,
    accountType: row.user.accountType as "personal" | "business",
    status: row.user.status,
    competitionEligibleByAge: gate.allowed && gate.competitionEligible,
    profile: {
      handle: row.profile.handle,
      displayName: row.profile.displayName,
      avatarUrl: row.profile.avatarUrl,
      bio: row.profile.bio,
      privateAccount: row.profile.privateAccount,
      interests: row.profile.interests,
    },
    memberships: memberships
      .filter((m) => m.member.status === "active" && m.business.status !== "closed")
      .map((m) => ({
        memberId: m.member.id,
        role: m.member.role,
        permissions: [...effectivePermissions(m.member.role, m.member.permissionOverrides as PermissionOverrides | null)],
        business: publicBusinessSummary(m.business),
      })),
    pendingInvitations: memberships.filter((m) => m.member.status === "invited").length,
  };
}

export function publicBusinessSummary(b: typeof businesses.$inferSelect) {
  return {
    id: b.id,
    name: b.name,
    slug: b.slug,
    tagline: b.tagline,
    logoUrl: b.logoUrl,
    country: b.country,
    verificationStatus: b.verificationStatus,
    status: b.status,
  };
}

export async function invitationsFor(db: Db, userId: string) {
  const rows = await db
    .select({ member: businessMembers, business: businesses, inviter: userProfiles })
    .from(businessMembers)
    .innerJoin(businesses, eq(businesses.id, businessMembers.businessId))
    .leftJoin(userProfiles, eq(userProfiles.userId, businessMembers.invitedBy))
    .where(and(eq(businessMembers.userId, userId), eq(businessMembers.status, "invited")));
  return rows.map((r) => ({
    id: r.member.id,
    role: r.member.role,
    invitedAt: r.member.createdAt,
    invitedBy: r.inviter ? { handle: r.inviter.handle, displayName: r.inviter.displayName } : null,
    business: publicBusinessSummary(r.business),
  }));
}

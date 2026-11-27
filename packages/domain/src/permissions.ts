/**
 * Business workspace roles & permissions (tenant-scoped).
 * The API enforces these on every business-scoped route; the UI uses them only to hide/disable controls.
 */
export const BUSINESS_PERMISSIONS = [
  "business.profile.edit",
  "business.members.manage",
  "business.billing.manage",
  "business.settings.manage",
  "content.publish",
  "content.manage",
  "catalog.manage",
  "campaigns.manage",
  "competitions.judge",
  "fulfillment.manage",
  "audience.broadcast",
  "inbox.reply",
  "analytics.view",
  "audit.view",
] as const;
export type BusinessPermission = (typeof BUSINESS_PERMISSIONS)[number];

export const BUSINESS_ROLES = ["owner", "admin", "manager", "content_editor", "support_agent", "analyst"] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export const ROLE_LABELS: Record<BusinessRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Campaign manager",
  content_editor: "Content editor",
  support_agent: "Support agent",
  analyst: "Analyst",
};

/** Higher rank = more authority. Used to prevent privilege escalation when assigning roles. */
const ROLE_RANK: Record<BusinessRole, number> = {
  owner: 100,
  admin: 80,
  manager: 50,
  content_editor: 30,
  support_agent: 20,
  analyst: 10,
};

const ALL: BusinessPermission[] = [...BUSINESS_PERMISSIONS];

export const ROLE_PERMISSIONS: Record<BusinessRole, readonly BusinessPermission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== "business.billing.manage"),
  manager: [
    "content.publish", "content.manage", "catalog.manage", "campaigns.manage", "competitions.judge",
    "fulfillment.manage", "audience.broadcast", "inbox.reply", "analytics.view",
  ],
  content_editor: ["content.publish", "content.manage", "analytics.view"],
  support_agent: ["inbox.reply", "fulfillment.manage"],
  analyst: ["analytics.view"],
};

export interface PermissionOverrides {
  grant?: BusinessPermission[];
  revoke?: BusinessPermission[];
}

/** Permissions that can never be granted by override (owner-only by design). */
const NON_GRANTABLE: ReadonlySet<BusinessPermission> = new Set<BusinessPermission>(["business.billing.manage"]);

export function effectivePermissions(role: BusinessRole, overrides?: PermissionOverrides | null): Set<BusinessPermission> {
  const set = new Set<BusinessPermission>(ROLE_PERMISSIONS[role]);
  if (role === "owner") return set; // owner permissions are not reducible
  for (const p of overrides?.grant ?? []) if (!NON_GRANTABLE.has(p)) set.add(p);
  for (const p of overrides?.revoke ?? []) set.delete(p);
  return set;
}

export function hasPermission(
  membership: { role: BusinessRole; permissionOverrides?: PermissionOverrides | null } | null | undefined,
  permission: BusinessPermission,
): boolean {
  if (!membership) return false;
  return effectivePermissions(membership.role, membership.permissionOverrides).has(permission);
}

/**
 * Can `actorRole` assign `targetRole` to someone (or change/remove a member currently holding `currentRole`)?
 * Rules: ownership is only transferred via a dedicated flow (never by role assignment); nobody may assign a role
 * at or above their own rank, or modify a member at or above their own rank — except owners, who may appoint admins.
 */
export function canAssignRole(actorRole: BusinessRole, targetRole: BusinessRole, currentRole?: BusinessRole): boolean {
  if (targetRole === "owner" || currentRole === "owner") return false;
  if (actorRole === "owner") return true;
  const actor = ROLE_RANK[actorRole];
  if (currentRole && ROLE_RANK[currentRole] >= actor) return false;
  return ROLE_RANK[targetRole] < actor;
}

/** Can `actorRole` remove a member who holds `targetRole`? */
export function canRemoveMember(actorRole: BusinessRole, targetRole: BusinessRole): boolean {
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  return ROLE_RANK[targetRole] < ROLE_RANK[actorRole];
}

export const PLATFORM_ROLES = ["user", "moderator", "admin"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

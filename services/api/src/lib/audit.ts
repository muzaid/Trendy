import { auditLogs, type Db } from "@vybe/db";
import type { AnyRequest } from "./session";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId?: string | null;
  businessId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Append-only audit trail for privileged actions. Never include secrets or message contents in metadata. */
export async function audit(db: Db, req: AnyRequest, entry: AuditEntry) {
  await db.insert(auditLogs).values({
    actorId: req.user?.id ?? null,
    businessId: entry.businessId ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    metadata: entry.metadata ?? null,
    requestId: req.id,
  });
}

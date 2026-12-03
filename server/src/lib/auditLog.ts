import { db } from '../db/index.js';
import { auditLogs } from '../db/schema.js';

export interface RecordAuditLogParams {
  companyId: number;
  /** null for system actions or people without an account (e.g. someone declining an invitation). */
  userId: number | null;
  action: string;
  entityType?: string;
  entityId?: number;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(params: RecordAuditLogParams): Promise<void> {
  await db.insert(auditLogs).values({
    companyId: params.companyId,
    userId: params.userId,
    action: params.action,
    entityType: params.entityType ?? null,
    entityId: params.entityId ?? null,
    metadata: params.metadata ?? null,
  });
}

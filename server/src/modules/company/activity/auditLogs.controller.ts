import type { Request, Response } from 'express';
import { and, count, desc, eq, gte, inArray, like, lt, or, type SQL } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { auditLogs, guidelines, users } from '../../../db/schema.js';
import { HttpError } from '../../../lib/http.js';
import { parsePagination } from '../../../lib/pagination.js';
import { parseId } from '../../../lib/validate.js';

/** Filter groups offered by the activity page. Mapped server-side so only known actions are queried. */
const ACTIVITY_TYPES: Record<string, SQL> = {
  guidelines: like(auditLogs.action, 'guideline.%'),
  team: or(
    like(auditLogs.action, 'invitation.%'),
    like(auditLogs.action, 'team.%'),
    like(auditLogs.action, 'group.%'),
    inArray(auditLogs.action, [
      'user.created',
      'user.deleted',
      'user.role_changed',
      'user.deactivated',
      'user.reactivated',
      'user.password_reset_sent',
      'user.groups_changed',
    ]),
  )!,
  company: or(like(auditLogs.action, 'company.%'), like(auditLogs.action, 'category.%'))!,
  signins: eq(auditLogs.action, 'user.logged_in'),
  profile: eq(auditLogs.action, 'user.profile_updated'),
};

function parseDateParam(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === '') return undefined;
  const date = typeof value === 'string' ? new Date(value) : new Date(NaN);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, `${field} must be a valid date`);
  return date;
}

export async function list(req: Request, res: Response) {
  const { page, pageSize, offset } = parsePagination(req.query);

  const conditions: SQL[] = [eq(auditLogs.companyId, req.user!.companyId)];

  const type = typeof req.query.type === 'string' ? req.query.type : '';
  if (type) {
    const condition = ACTIVITY_TYPES[type];
    if (!condition) throw new HttpError(400, 'Unknown activity type');
    conditions.push(condition);
  }

  if (req.query.userId !== undefined && req.query.userId !== '') {
    conditions.push(eq(auditLogs.userId, parseId(req.query.userId)));
  }

  const from = parseDateParam(req.query.from, 'from');
  const to = parseDateParam(req.query.to, 'to');
  if (from) conditions.push(gte(auditLogs.createdAt, from));
  if (to) conditions.push(lt(auditLogs.createdAt, to));

  const whereClause = and(...conditions);

  const [{ total }] = await db.select({ total: count() }).from(auditLogs).where(whereClause);

  const items = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      userId: auditLogs.userId,
      userEmail: users.email,
      // Current title of the guideline the entry refers to; null once it has been deleted.
      entityTitle: guidelines.title,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .leftJoin(
      guidelines,
      and(
        eq(auditLogs.entityType, 'guideline'),
        eq(guidelines.id, auditLogs.entityId),
        eq(guidelines.companyId, auditLogs.companyId),
      ),
    )
    .where(whereClause)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(pageSize)
    .offset(offset);

  res.json({ items, total, page, pageSize });
}

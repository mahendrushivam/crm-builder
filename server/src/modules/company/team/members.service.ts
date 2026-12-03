import { and, eq, sql } from 'drizzle-orm';
import { userCanSeeCategorySql } from '../../../auth/scope.js';
import { db } from '../../../db/index.js';
import { users } from '../../../db/schema.js';
import { HttpError } from '../../../lib/http.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Last-admin guard (docs/roadmap/README.md §3.2): a company always keeps at least one active Admin.
 * Locks the company's active admins first, so two Admins demoting each other at the same moment
 * can't both succeed.
 */
export async function assertAnotherActiveAdmin(
  tx: Tx,
  companyId: number,
  userId: number,
  action: string,
) {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.companyId, companyId), eq(users.role, 'admin'), eq(users.status, 'active')))
    .for('update');
  if (!admins.some((a) => a.id !== userId)) {
    throw new HttpError(
      409,
      `You can't ${action} the last active admin. Make someone else an admin first.`,
    );
  }
}

const canSee = (enforced: boolean) =>
  userCanSeeCategorySql(
    { id: sql.raw('"users"."id"'), role: sql.raw('"users"."role"') },
    sql.raw('g.category_id'),
    enforced,
  );

/**
 * Published guidelines each member can see (M5: their categories) and how many of those they're up
 * to date on (for "Guidelines acknowledged x/y"). Columns are written out qualified: drizzle leaves
 * them unqualified in single-table selects.
 */
export const visibleGuidelineCount = (enforced: boolean) => sql<number>`(
  select count(*)::int from guidelines g
  where g.company_id = "users"."company_id" and g.status = 'published' and ${canSee(enforced)}
)`;

export const upToDateGuidelineCount = (enforced: boolean) => sql<number>`(
  select count(*)::int from guidelines g
  where g.company_id = "users"."company_id" and g.status = 'published' and ${canSee(enforced)}
    and exists (
      select 1 from guideline_acknowledgments a
      join guideline_versions v on v.id = a.guideline_version_id
      where a.guideline_id = g.id and a.user_id = "users"."id"
        and v.version_number >= g.ack_required_from_version
    )
)`;

export async function findMember(companyId: number, id: number) {
  const [member] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id), eq(users.companyId, companyId)));
  if (!member) throw new HttpError(404, 'User not found');
  return member;
}

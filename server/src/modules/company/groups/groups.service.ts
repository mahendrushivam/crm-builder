import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import {
  categoryAccess,
  categoryEditors,
  groupMembers,
  groups,
  guidelineCategories,
  guidelines,
  users,
} from '../../../db/schema.js';
import { can, type Role } from '../../../auth/permissions.js';
import { HttpError } from '../../../lib/http.js';
import { isFeatureEnabled } from '../../../lib/features.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = Tx | typeof db;

/** Parses a list of group ids from a request body (array of numbers). */
export function readGroupIds(value: unknown, field = 'groupIds'): number[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || !value.every((id) => Number.isInteger(id) && id > 0)) {
    throw new HttpError(400, `${field} must be a list of group ids`);
  }
  return [...new Set(value as number[])];
}

/** Makes sure every id is a group of this company (400 otherwise). */
export async function requireCompanyGroups(executor: Executor, companyId: number, ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await executor
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(and(eq(groups.companyId, companyId), inArray(groups.id, ids)));
  if (rows.length !== ids.length) throw new HttpError(400, 'Unknown group');
  return rows;
}

/** Replaces someone's group memberships. */
export async function setUserGroups(tx: Tx, userId: number, groupIds: number[]) {
  await tx.delete(groupMembers).where(eq(groupMembers.userId, userId));
  if (groupIds.length) {
    await tx.insert(groupMembers).values(groupIds.map((groupId) => ({ groupId, userId })));
  }
}

/** Groups of each user, for lists: Map<userId, {id, name}[]>. */
export async function groupsByUser(companyId: number, userIds: number[]) {
  const map = new Map<number, Array<{ id: number; name: string }>>();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: groupMembers.userId, id: groups.id, name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groups.companyId, companyId), inArray(groupMembers.userId, userIds)))
    .orderBy(asc(groups.name));
  for (const row of rows) {
    const list = map.get(row.userId) ?? [];
    list.push({ id: row.id, name: row.name });
    map.set(row.userId, list);
  }
  return map;
}

/** everyone: open category. group: restricted, visible through a group. admin: restricted, visible because Admins see all. */
export type CategoryAccessLevel = 'everyone' | 'group' | 'admin' | 'hidden';

/**
 * What someone with this role and these groups would see and edit (invite modal preview, "Preview
 * access as…"). Mirrors auth/scope.ts; tested against it in the permission-matrix suite.
 */
export async function accessPreview(companyId: number, role: Role, groupIds: number[]) {
  // With scoped access switched off for the company, restricted categories are open to everyone.
  const enforced = await isFeatureEnabled('scoped_access', companyId);
  const categories = await db
    .select({
      id: guidelineCategories.id,
      name: guidelineCategories.name,
      visibility: guidelineCategories.visibility,
      // Qualified by hand: drizzle leaves columns unqualified in single-table selects.
      published: sql<number>`(select count(*)::int from ${guidelines} g where g.category_id = "guideline_categories"."id" and g.status = 'published')`,
    })
    .from(guidelineCategories)
    .where(eq(guidelineCategories.companyId, companyId))
    .orderBy(asc(guidelineCategories.position), asc(guidelineCategories.id));

  const links = async (table: typeof categoryAccess | typeof categoryEditors) =>
    groupIds.length
      ? db
          .select({ categoryId: table.categoryId, groupName: groups.name })
          .from(table)
          .innerJoin(groups, eq(groups.id, table.groupId))
          .where(inArray(table.groupId, groupIds))
      : [];
  const access = await links(categoryAccess);
  const editing = await links(categoryEditors);

  const admin = can({ role }, 'guidelines.editAny');
  const result = categories.map((category) => {
    const via = [
      ...new Set(
        [...access, ...editing].filter((l) => l.categoryId === category.id).map((l) => l.groupName),
      ),
    ].sort();
    const level: CategoryAccessLevel =
      category.visibility === 'everyone' || !enforced
        ? 'everyone'
        : via.length
          ? 'group'
          : admin
            ? 'admin'
            : 'hidden';
    const canEdit =
      admin ||
      (can({ role }, 'guidelines.edit') && editing.some((l) => l.categoryId === category.id));
    return { ...category, access: level, via, canEdit };
  });

  const total = result.reduce((sum, c) => sum + c.published, 0);
  const visible = result
    .filter((c) => c.access !== 'hidden')
    .reduce((sum, c) => sum + c.published, 0);
  return { role, enforced, visibleGuidelines: visible, totalGuidelines: total, categories: result };
}

/** Active members of the company with their role, for member pickers. */
export function companyMembers(companyId: number) {
  return db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      status: users.status,
    })
    .from(users)
    .where(eq(users.companyId, companyId))
    .orderBy(asc(users.email));
}

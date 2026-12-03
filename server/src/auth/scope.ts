import type { Request } from 'express';
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '../db/index.js';
import {
  categoryAccess,
  categoryEditors,
  groupMembers,
  guidelineCategories,
  guidelines,
} from '../db/schema.js';
import { can, type PermissionSubject } from './permissions.js';
import { isFeatureEnabled } from '../lib/features.js';

/**
 * THE single place that decides which guidelines someone can see and edit (docs/roadmap/README.md
 * §3.2, M5). Roles (permissions.ts) say *what* people can do; this says *where*.
 *
 *  - Admins see and edit everything in their company.
 *  - A category is visible to everyone in the company, or (restricted) only to members of its
 *    access groups and editor groups. Invisible means absent: lists, counts and search leave it out,
 *    and direct URLs return 404.
 *  - Editors edit only in categories where they belong to an editor group (D-10).
 *  - Unpublished drafts are visible only to people who can edit them; archived guidelines only to
 *    people who can see the archive (Admins).
 */

type Executor = Pick<typeof db, 'select'>;

export interface AccessScope extends PermissionSubject {
  /** Admins: every category, no filtering. */
  everything: boolean;
  /** Whether restricted categories are enforced for this company (feature `scoped_access`, M6 rollout). */
  enforceVisibility: boolean;
  groupIds: number[];
  /** Categories the person can see (ignored when `everything`). */
  visibleCategoryIds: number[];
  /** Categories the person can edit (ignored when `everything`). */
  editableCategoryIds: number[];
}

export async function loadScope(
  user: PermissionSubject,
  executor: Executor = db,
): Promise<AccessScope> {
  const enforceVisibility = await isFeatureEnabled('scoped_access', user.companyId);
  const base = { id: user.id, companyId: user.companyId, role: user.role, enforceVisibility };
  if (can(user, 'guidelines.editAny')) {
    return {
      ...base,
      everything: true,
      groupIds: [],
      visibleCategoryIds: [],
      editableCategoryIds: [],
    };
  }

  const memberships = await executor
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(eq(groupMembers.userId, user.id));
  const groupIds = memberships.map((m) => m.groupId);

  const viaGroups = (table: typeof categoryAccess | typeof categoryEditors) =>
    groupIds.length
      ? // Qualified by hand: drizzle leaves columns unqualified in single-table selects.
        sql`"guideline_categories"."id" in (select ${table.categoryId} from ${table} where ${inArray(table.groupId, groupIds)})`
      : sql`false`;

  const categories = await executor
    .select({
      id: guidelineCategories.id,
      visible: sql<boolean>`(${guidelineCategories.visibility} = 'everyone' or ${viaGroups(categoryAccess)} or ${viaGroups(categoryEditors)})`,
      editorGroup: sql<boolean>`${viaGroups(categoryEditors)}`,
    })
    .from(guidelineCategories)
    .where(eq(guidelineCategories.companyId, user.companyId));

  return {
    ...base,
    everything: false,
    groupIds,
    // With scoped access switched off for the company, every category is visible (M4 behaviour).
    visibleCategoryIds: categories.filter((c) => c.visible || !enforceVisibility).map((c) => c.id),
    editableCategoryIds: can(user, 'guidelines.edit')
      ? categories.filter((c) => c.editorGroup).map((c) => c.id)
      : [],
  };
}

const scopes = new WeakMap<Request, Promise<AccessScope>>();

/** The signed-in user's scope, loaded once per request. */
export function scopeFor(req: Request): Promise<AccessScope> {
  let scope = scopes.get(req);
  if (!scope) {
    scope = loadScope(req.user!);
    scopes.set(req, scope);
  }
  return scope;
}

// ---- Checks on loaded rows --------------------------------------------------------------------

export function canSeeCategory(scope: AccessScope, categoryId: number): boolean {
  return scope.everything || scope.visibleCategoryIds.includes(categoryId);
}

export function canEditCategory(scope: AccessScope, categoryId: number): boolean {
  return scope.everything || scope.editableCategoryIds.includes(categoryId);
}

interface GuidelineForScope {
  companyId: number;
  categoryId: number;
  status: string;
}

/** May this person change the guideline (details, drafts, publish, restore)? */
export function canEditGuideline(scope: AccessScope, guideline: GuidelineForScope): boolean {
  return guideline.companyId === scope.companyId && canEditCategory(scope, guideline.categoryId);
}

export function canSeeGuideline(scope: AccessScope, guideline: GuidelineForScope): boolean {
  if (guideline.companyId !== scope.companyId) return false;
  if (!canSeeCategory(scope, guideline.categoryId)) return false;
  if (guideline.status === 'archived') return can(scope, 'guidelines.viewArchived');
  if (guideline.status === 'draft') return canEditGuideline(scope, guideline);
  return true;
}

/** Per-guideline capabilities sent to the client so the UI only offers what the server allows. */
export function guidelineCapabilities(scope: AccessScope, guideline: GuidelineForScope) {
  const sameCompany = guideline.companyId === scope.companyId;
  return {
    edit: canEditGuideline(scope, guideline),
    archive: sameCompany && can(scope, 'guidelines.archive'),
    delete: sameCompany && can(scope, 'guidelines.delete'),
    viewReports: sameCompany && can(scope, 'guidelines.viewReports'),
  };
}

// ---- SQL for list queries ---------------------------------------------------------------------

function idsIn(column: SQL | AnyPgColumn, ids: number[]): SQL {
  return ids.length
    ? sql`${column} in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql`false`;
}

export function visibleCategoryWhere(
  scope: AccessScope,
  column: AnyPgColumn = guidelines.categoryId,
): SQL {
  return scope.everything ? sql`true` : idsIn(column, scope.visibleCategoryIds);
}

export function editableCategoryWhere(
  scope: AccessScope,
  column: AnyPgColumn = guidelines.categoryId,
): SQL {
  return scope.everything ? sql`true` : idsIn(column, scope.editableCategoryIds);
}

/**
 * Guidelines the person can see, in any status. Every list, count and search goes through this
 * (or narrows it further), so restricted titles can't leak through a forgotten filter.
 */
export function visibleGuidelinesWhere(scope: AccessScope): SQL {
  const statusRule = or(
    eq(guidelines.status, 'published'),
    and(eq(guidelines.status, 'draft'), editableCategoryWhere(scope)),
    can(scope, 'guidelines.viewArchived') ? eq(guidelines.status, 'archived') : sql`false`,
  )!;
  return and(eq(guidelines.companyId, scope.companyId), visibleCategoryWhere(scope), statusRule)!;
}

/** Guidelines the person can edit. */
export function editableGuidelinesWhere(scope: AccessScope): SQL {
  return and(eq(guidelines.companyId, scope.companyId), editableCategoryWhere(scope))!;
}

/**
 * SQL: can the user `userId` (a column of an outer `users` row) see category `categoryId`?
 * Used for audiences: acknowledgment denominators, reports and notification recipients.
 * `enforced: false` (scoped access switched off for the company) means everyone can.
 * Column references are written out because drizzle leaves them unqualified in single-table selects.
 */
export function userCanSeeCategorySql(
  user: { id: SQL; role: SQL },
  categoryId: SQL | number,
  enforced = true,
): SQL {
  if (!enforced) return sql`true`;
  return sql`(
    ${user.role} = 'admin'
    or exists (select 1 from guideline_categories c where c.id = ${categoryId} and c.visibility = 'everyone')
    or exists (select 1 from group_members gm join category_access ca on ca.group_id = gm.group_id
               where gm.user_id = ${user.id} and ca.category_id = ${categoryId})
    or exists (select 1 from group_members gm join category_editors ce on ce.group_id = gm.group_id
               where gm.user_id = ${user.id} and ce.category_id = ${categoryId})
  )`;
}

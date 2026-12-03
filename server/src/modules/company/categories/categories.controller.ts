import type { Request, Response } from 'express';
import { and, asc, count, eq, inArray, max, ne, sql } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import {
  CATEGORY_VISIBILITIES,
  categoryAccess,
  categoryEditors,
  groups,
  guidelineCategories,
  guidelines,
  type CategoryVisibility,
} from '../../../db/schema.js';
import { canEditCategory, scopeFor, visibleCategoryWhere } from '../../../auth/scope.js';
import { readGroupIds, requireCompanyGroups } from '../groups/groups.service.js';
import { can } from '../../../auth/permissions.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { HttpError, isUniqueViolation } from '../../../lib/http.js';
import { optionalString, parseId } from '../../../lib/validate.js';
import { getOrCreateDefaultCategory } from './categories.service.js';

const MAX_NAME_LENGTH = 100;

function readName(body: unknown): string {
  const name = optionalString((body as Record<string, unknown> | undefined)?.name, 'Name', {
    maxLength: MAX_NAME_LENGTH,
  })?.trim();
  if (!name) throw new HttpError(400, 'Name is required');
  return name;
}

async function loadCategory(req: Request) {
  const id = parseId(req.params.id);
  const [category] = await db
    .select()
    .from(guidelineCategories)
    .where(
      and(eq(guidelineCategories.id, id), eq(guidelineCategories.companyId, req.user!.companyId)),
    );
  if (!category) throw new HttpError(404, 'Not found');
  return category;
}

/**
 * Categories the person can see, in display order, with published counts. Everyone learns each
 * category's visibility (for the lock icon) and whether they can add guidelines to it; people who
 * manage categories also get its access and editor groups (M5).
 */
export async function list(req: Request, res: Response) {
  const scope = await scopeFor(req);
  await getOrCreateDefaultCategory(scope.companyId);

  const rows = await db
    .select({
      id: guidelineCategories.id,
      name: guidelineCategories.name,
      position: guidelineCategories.position,
      visibility: guidelineCategories.visibility,
      guidelineCount: sql<number>`count(${guidelines.id}) filter (where ${guidelines.status} = 'published')::int`,
      archivedCount: sql<number>`count(${guidelines.id}) filter (where ${guidelines.status} = 'archived')::int`,
    })
    .from(guidelineCategories)
    .leftJoin(guidelines, eq(guidelines.categoryId, guidelineCategories.id))
    .where(
      and(
        eq(guidelineCategories.companyId, scope.companyId),
        visibleCategoryWhere(scope, guidelineCategories.id),
      ),
    )
    .groupBy(guidelineCategories.id)
    .orderBy(asc(guidelineCategories.position), asc(guidelineCategories.id));

  const showArchived = can(scope, 'guidelines.viewArchived');
  const manage = can(scope, 'categories.manage');
  const groupsOf = manage ? await categoryGroups(rows.map((r) => r.id)) : null;
  res.json(
    rows.map((row) => ({
      ...row,
      archivedCount: showArchived ? row.archivedCount : null,
      canEdit: canEditCategory(scope, row.id),
      accessGroups: groupsOf ? groupsOf.access(row.id) : null,
      editorGroups: groupsOf ? groupsOf.editors(row.id) : null,
    })),
  );
}

async function categoryGroups(categoryIds: number[]) {
  const load = (table: typeof categoryAccess | typeof categoryEditors) =>
    categoryIds.length
      ? db
          .select({ categoryId: table.categoryId, id: groups.id, name: groups.name })
          .from(table)
          .innerJoin(groups, eq(groups.id, table.groupId))
          .where(inArray(table.categoryId, categoryIds))
          .orderBy(asc(groups.name))
      : Promise.resolve([]);
  const [access, editors] = await Promise.all([load(categoryAccess), load(categoryEditors)]);
  const pick = (list: typeof access, categoryId: number) =>
    list.filter((l) => l.categoryId === categoryId).map(({ id, name }) => ({ id, name }));
  return { access: (id: number) => pick(access, id), editors: (id: number) => pick(editors, id) };
}

export async function create(req: Request, res: Response) {
  const name = readName(req.body);
  const companyId = req.user!.companyId;
  // Make sure the default category exists first, so it stays first and uploads keep a home.
  await getOrCreateDefaultCategory(companyId);

  const [{ maxPosition }] = await db
    .select({ maxPosition: max(guidelineCategories.position) })
    .from(guidelineCategories)
    .where(eq(guidelineCategories.companyId, companyId));

  let category;
  try {
    [category] = await db
      .insert(guidelineCategories)
      .values({ companyId, name, position: (maxPosition ?? -1) + 1 })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err))
      throw new HttpError(409, 'A category with this name already exists');
    throw err;
  }

  await recordAuditLog({
    companyId,
    userId: req.user!.id,
    action: 'category.created',
    entityType: 'category',
    entityId: category.id,
    metadata: { name },
  });
  res.status(201).json({
    ...category,
    guidelineCount: 0,
    archivedCount: 0,
    canEdit: true,
    accessGroups: [],
    editorGroups: [],
  });
}

/**
 * PATCH /:id { name?, visibility?, accessGroupIds?, editorGroupIds? }
 * Rename, and (M5) decide who can see the category and whose Editors can edit it.
 */
export async function update(req: Request, res: Response) {
  const category = await loadCategory(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = body.name === undefined ? undefined : readName(body);
  const visibility = body.visibility === undefined ? undefined : body.visibility;
  if (
    visibility !== undefined &&
    !CATEGORY_VISIBILITIES.includes(visibility as CategoryVisibility)
  ) {
    throw new HttpError(400, 'Visibility must be "everyone" or "restricted"');
  }
  const accessGroupIds = readGroupIds(body.accessGroupIds, 'accessGroupIds');
  const editorGroupIds = readGroupIds(body.editorGroupIds, 'editorGroupIds');
  if ([name, visibility, accessGroupIds, editorGroupIds].every((v) => v === undefined)) {
    throw new HttpError(400, 'Nothing to update');
  }

  const companyId = req.user!.companyId;
  let updated;
  try {
    updated = await db.transaction(async (tx) => {
      const accessGroups = accessGroupIds
        ? await requireCompanyGroups(tx, companyId, accessGroupIds)
        : null;
      const editorGroups = editorGroupIds
        ? await requireCompanyGroups(tx, companyId, editorGroupIds)
        : null;
      const columns = {
        ...(name !== undefined ? { name } : {}),
        ...(visibility !== undefined ? { visibility: visibility as CategoryVisibility } : {}),
      };
      const [row] = Object.keys(columns).length
        ? await tx
            .update(guidelineCategories)
            .set(columns)
            .where(eq(guidelineCategories.id, category.id))
            .returning()
        : [category];
      if (accessGroupIds) {
        await tx.delete(categoryAccess).where(eq(categoryAccess.categoryId, category.id));
        if (accessGroupIds.length) {
          await tx
            .insert(categoryAccess)
            .values(accessGroupIds.map((groupId) => ({ categoryId: category.id, groupId })));
        }
      }
      if (editorGroupIds) {
        await tx.delete(categoryEditors).where(eq(categoryEditors.categoryId, category.id));
        if (editorGroupIds.length) {
          await tx
            .insert(categoryEditors)
            .values(editorGroupIds.map((groupId) => ({ categoryId: category.id, groupId })));
        }
      }
      return { row, accessGroups, editorGroups };
    });
  } catch (err) {
    if (isUniqueViolation(err))
      throw new HttpError(409, 'A category with this name already exists');
    throw err;
  }

  if (name !== undefined && name !== category.name) {
    await recordAuditLog({
      companyId,
      userId: req.user!.id,
      action: 'category.renamed',
      entityType: 'category',
      entityId: category.id,
      metadata: { from: category.name, to: name },
    });
  }
  if (visibility !== undefined || accessGroupIds || editorGroupIds) {
    await recordAuditLog({
      companyId,
      userId: req.user!.id,
      action: 'category.access_changed',
      entityType: 'category',
      entityId: category.id,
      metadata: {
        name: updated.row.name,
        visibility: updated.row.visibility,
        ...(updated.accessGroups ? { accessGroups: updated.accessGroups.map((g) => g.name) } : {}),
        ...(updated.editorGroups ? { editorGroups: updated.editorGroups.map((g) => g.name) } : {}),
      },
    });
  }
  res.json(updated.row);
}

/** PUT /order { ids: [...] }: the complete list of the company's category ids in the new order. */
export async function reorder(req: Request, res: Response) {
  const companyId = req.user!.companyId;
  const ids = (req.body as { ids?: unknown } | undefined)?.ids;
  if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) {
    throw new HttpError(400, 'ids must be an array of category ids');
  }

  const existing = await db
    .select({ id: guidelineCategories.id })
    .from(guidelineCategories)
    .where(eq(guidelineCategories.companyId, companyId));
  const existingIds = new Set(existing.map((c) => c.id));
  if (
    ids.length !== existingIds.size ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => existingIds.has(id))
  ) {
    throw new HttpError(400, 'ids must list every category exactly once');
  }

  await db.transaction(async (tx) => {
    for (const [position, id] of (ids as number[]).entries()) {
      await tx.update(guidelineCategories).set({ position }).where(eq(guidelineCategories.id, id));
    }
  });

  await recordAuditLog({
    companyId,
    userId: req.user!.id,
    action: 'category.reordered',
    entityType: 'category',
  });
  res.status(204).end();
}

/**
 * DELETE /:id?moveTo=<categoryId>. A category with guidelines (including archived ones) can only be
 * deleted by moving them to another category. The last category can't be deleted.
 */
export async function remove(req: Request, res: Response) {
  const category = await loadCategory(req);
  const companyId = req.user!.companyId;
  const moveToParam = req.query.moveTo;
  const moveTo = moveToParam !== undefined && moveToParam !== '' ? parseId(moveToParam) : undefined;

  const [{ others }] = await db
    .select({ others: count() })
    .from(guidelineCategories)
    .where(
      and(eq(guidelineCategories.companyId, companyId), ne(guidelineCategories.id, category.id)),
    );
  if (others === 0) throw new HttpError(409, "You can't delete the last category");

  const [{ guidelineCount }] = await db
    .select({ guidelineCount: count() })
    .from(guidelines)
    .where(eq(guidelines.categoryId, category.id));

  if (guidelineCount > 0 && moveTo === undefined) {
    return res.status(409).json({
      error: `This category contains ${guidelineCount} guideline${guidelineCount === 1 ? '' : 's'}. Choose a category to move them to.`,
      guidelineCount,
    });
  }

  await db.transaction(async (tx) => {
    if (guidelineCount > 0 && moveTo !== undefined) {
      if (moveTo === category.id) throw new HttpError(400, 'Choose a different category');
      const [target] = await tx
        .select({ id: guidelineCategories.id })
        .from(guidelineCategories)
        .where(
          and(eq(guidelineCategories.id, moveTo), eq(guidelineCategories.companyId, companyId)),
        );
      if (!target) throw new HttpError(400, 'Category to move to was not found');
      await tx
        .update(guidelines)
        .set({ categoryId: moveTo })
        .where(eq(guidelines.categoryId, category.id));
    }
    await tx.delete(guidelineCategories).where(inArray(guidelineCategories.id, [category.id]));
  });

  await recordAuditLog({
    companyId,
    userId: req.user!.id,
    action: 'category.deleted',
    entityType: 'category',
    entityId: category.id,
    metadata: { name: category.name, movedGuidelines: guidelineCount, moveTo: moveTo ?? null },
  });
  res.status(204).end();
}

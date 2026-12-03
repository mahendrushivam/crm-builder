import type { Request, Response } from 'express';
import { and, asc, count, desc, eq, ilike, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../../db/index.js';
import {
  categoryAccess,
  categoryEditors,
  groups,
  guidelineCategories,
  guidelineVersions,
  guidelines,
  users,
} from '../../../db/schema.js';
import { groupsByUser } from '../groups/groups.service.js';
import { can } from '../../../auth/permissions.js';
import {
  canEditCategory,
  canEditGuideline,
  canSeeCategory,
  editableCategoryWhere,
  guidelineCapabilities,
  loadScope,
  scopeFor,
  visibleGuidelinesWhere,
  type AccessScope,
} from '../../../auth/scope.js';
import { parsePagination } from '../../../lib/pagination.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { sendStoredFile } from '../../../lib/fileServing.js';
import { deleteUnreferencedFiles } from '../../../lib/storage.js';
import { HttpError } from '../../../lib/http.js';
import { escapeLike, optionalString, parseId } from '../../../lib/validate.js';
import {
  getOrCreateDefaultCategory,
  requireCompanyCategory,
} from '../categories/categories.service.js';
import { loadGuidelineForUser, shownVersion, type GuidelineRow } from './access.js';
import {
  audienceCount,
  hasDraft,
  lastAcknowledgment,
  upToDateAckAt,
  upToDateCount,
} from './queries.js';
import { createGuidelineWithVersion } from './versions/versions.service.js';

const MAX_TITLE_LENGTH = 255;
const MAX_DESCRIPTION_LENGTH = 10_000;
export const MAX_CHANGE_SUMMARY_LENGTH = 2_000;

const owners = alias(users, 'owners');
const uploaders = alias(users, 'uploaders');
const publishers = alias(users, 'publishers');
const currentVersions = alias(guidelineVersions, 'current_versions');
const draftVersions = alias(guidelineVersions, 'draft_versions');

/**
 * The version whose file people see: the published one, or the draft of a never-published
 * guideline (M6: files live only on versions).
 */
const shown = {
  mimeType: sql<string>`coalesce(${currentVersions.mimeType}, ${draftVersions.mimeType})`,
  fileSize: sql<number>`coalesce(${currentVersions.fileSize}, ${draftVersions.fileSize})`,
  uploadedBy: sql<number>`coalesce(${currentVersions.uploadedBy}, ${draftVersions.uploadedBy})`,
};

export function parseOptionalDate(value: unknown): Date | null {
  if (!value || typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function optionalId(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = typeof value === 'number' ? String(value) : value;
  try {
    return parseId(raw);
  } catch {
    throw new HttpError(400, `${field} is invalid`);
  }
}

export function readGuidelineFields(body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  return {
    title: optionalString(input.title, 'Title', { maxLength: MAX_TITLE_LENGTH })?.trim(),
    description: optionalString(input.description, 'Description', {
      maxLength: MAX_DESCRIPTION_LENGTH,
    }),
    reviewDate: optionalString(input.reviewDate, 'Review date', { maxLength: 64 }),
    categoryId: optionalId(input.categoryId, 'Category'),
    ownerId: optionalId(input.ownerId, 'Owner'),
    changeSummary: optionalString(input.changeSummary, 'Change summary', {
      maxLength: MAX_CHANGE_SUMMARY_LENGTH,
    }),
  };
}

/** Columns shared by the list and detail endpoints. */
function guidelineFields(user: AccessScope) {
  const reports = can(user, 'guidelines.viewReports');
  return {
    id: guidelines.id,
    companyId: guidelines.companyId,
    title: guidelines.title,
    description: guidelines.description,
    mimeType: shown.mimeType,
    fileSize: shown.fileSize,
    /** Number of the current published version (0 until the first publish). */
    version: sql<number>`coalesce(${currentVersions.versionNumber}, 0)`,
    status: guidelines.status,
    reviewDate: guidelines.reviewDate,
    archivedAt: guidelines.archivedAt,
    createdAt: guidelines.createdAt,
    updatedAt: guidelines.updatedAt,
    categoryId: guidelines.categoryId,
    categoryName: guidelineCategories.name,
    ownerId: guidelines.ownerId,
    ownerEmail: owners.email,
    uploadedBy: shown.uploadedBy,
    uploadedByEmail: uploaders.email,
    currentVersionId: guidelines.currentVersionId,
    ackRequiredFromVersion: guidelines.ackRequiredFromVersion,
    ackDueAt: guidelines.ackDueAt,
    changeSummary: currentVersions.changeSummary,
    changeType: currentVersions.changeType,
    publishedAt: currentVersions.publishedAt,
    publishedByEmail: publishers.email,
    /** When *I* became up to date with the latest material change (null: needs my acknowledgment). */
    acknowledgedAt: upToDateAckAt(user.id),
    lastAcknowledgment: lastAcknowledgment(user.id),
    acknowledgedCount: reports ? upToDateCount(user.enforceVisibility) : sql<null>`null`,
    /** Active people who can see it: the denominator for acknowledgedCount (M5). */
    audienceCount: reports ? audienceCount(user.enforceVisibility) : sql<null>`null`,
    hasDraft,
  };
}

function selectGuidelines(user: AccessScope) {
  return db
    .select(guidelineFields(user))
    .from(guidelines)
    .innerJoin(guidelineCategories, eq(guidelines.categoryId, guidelineCategories.id))
    .innerJoin(owners, eq(guidelines.ownerId, owners.id))
    .leftJoin(currentVersions, eq(currentVersions.id, guidelines.currentVersionId))
    .leftJoin(
      draftVersions,
      and(
        isNull(guidelines.currentVersionId),
        eq(draftVersions.guidelineId, guidelines.id),
        eq(draftVersions.status, 'draft'),
      ),
    )
    .leftJoin(uploaders, eq(uploaders.id, shown.uploadedBy))
    .leftJoin(publishers, eq(publishers.id, currentVersions.publishedBy))
    .$dynamic();
}

type SelectedGuideline = Awaited<
  ReturnType<ReturnType<typeof selectGuidelines>['execute']>
>[number];

function present(scope: AccessScope, row: SelectedGuideline) {
  const { companyId, ...rest } = row;
  const permissions = guidelineCapabilities(scope, {
    companyId,
    categoryId: row.categoryId,
    status: row.status,
  });
  // Only people who can edit a guideline learn that a draft exists.
  return { ...rest, hasDraft: permissions.edit ? row.hasDraft : false, permissions };
}

/** Active people in the company (deactivated members don't count towards acknowledgment progress). */
async function countActiveMembers(companyId: number): Promise<number> {
  const [{ total }] = await db
    .select({ total: count() })
    .from(users)
    .where(and(eq(users.companyId, companyId), eq(users.status, 'active')));
  return total;
}

/** Guidelines with a draft the user may work on (never-published ones, or a pending new version). */
function draftsCondition(scope: AccessScope): SQL {
  return and(
    eq(guidelines.companyId, scope.companyId),
    editableCategoryWhere(scope),
    ne(guidelines.status, 'archived'),
    or(eq(guidelines.status, 'draft'), hasDraft)!,
  )!;
}

export async function list(req: Request, res: Response) {
  const user = await scopeFor(req);
  const { page, pageSize, offset } = parsePagination(req.query);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 255) : '';
  const needsMyAck = req.query.needsMyAck === 'true';
  const reviewOverdue = req.query.reviewOverdue === 'true';
  const categoryId = optionalId(req.query.categoryId, 'Category');
  const ownerId = optionalId(req.query.ownerId, 'Owner');
  const status =
    typeof req.query.status === 'string' && req.query.status ? req.query.status : 'published';
  const sort = req.query.sort === 'due' ? 'due' : 'updated';

  // Scope first: restricted categories, other people's drafts and the archive never leak (M5).
  const conditions: SQL[] = [visibleGuidelinesWhere(user)];
  if (status === 'published') conditions.push(eq(guidelines.status, 'published'));
  else if (status === 'archived') {
    if (!can(user, 'guidelines.viewArchived')) throw new HttpError(403, 'Forbidden');
    conditions.push(eq(guidelines.status, 'archived'));
  } else if (status === 'drafts') {
    if (!can(user, 'guidelines.edit')) throw new HttpError(403, 'Forbidden');
    conditions.push(draftsCondition(user));
  } else throw new HttpError(400, 'Unknown status');

  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    conditions.push(or(ilike(guidelines.title, pattern), ilike(guidelines.description, pattern))!);
  }
  if (needsMyAck) conditions.push(isNull(upToDateAckAt(user.id)));
  if (reviewOverdue) conditions.push(lt(guidelines.reviewDate, new Date()));
  if (categoryId) conditions.push(eq(guidelines.categoryId, categoryId));
  if (ownerId) conditions.push(eq(guidelines.ownerId, ownerId));
  const whereClause = and(...conditions);

  const [{ total }] = await db.select({ total: count() }).from(guidelines).where(whereClause);

  const order =
    sort === 'due'
      ? [
          sql`${guidelines.ackDueAt} asc nulls last`,
          desc(guidelines.updatedAt),
          desc(guidelines.id),
        ]
      : [desc(guidelines.updatedAt), desc(guidelines.id)];

  const rows = await selectGuidelines(user)
    .where(whereClause)
    .orderBy(...order)
    .limit(pageSize)
    .offset(offset);

  // Company size for report viewers (each row also carries its own audienceCount).
  const memberCount = can(user, 'guidelines.viewReports')
    ? await countActiveMembers(user.companyId)
    : null;

  res.json({ items: rows.map((row) => present(user, row)), total, page, pageSize, memberCount });
}

/** One guideline as the API presents it (same shape as GET /:id), for responses to changes. */
export async function presentGuideline(scope: AccessScope, id: number) {
  const [row] = await selectGuidelines(scope).where(eq(guidelines.id, id));
  return { ...present(scope, row), memberCount: row.audienceCount };
}

export async function getOne(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guideline = await loadGuidelineForUser(req);

  const [row] = await selectGuidelines(user).where(eq(guidelines.id, guideline.id));
  // For a single guideline, the denominator is its audience: active people who can see it.
  res.json({ ...present(user, row), memberCount: row.audienceCount });
}

/** Personal counts for the Home page and the library's saved views. */
export async function summary(req: Request, res: Response) {
  const user = await scopeFor(req);

  const [row] = await db
    .select({
      total: count(),
      acknowledged: sql<number>`count(${upToDateAckAt(user.id)})::int`,
      reviewOverdue: sql<number>`count(*) filter (where ${guidelines.reviewDate} < now())::int`,
    })
    .from(guidelines)
    .where(and(visibleGuidelinesWhere(user), eq(guidelines.status, 'published')));

  let drafts: number | null = null;
  if (can(user, 'guidelines.edit')) {
    const [{ value }] = await db
      .select({ value: count() })
      .from(guidelines)
      .where(draftsCondition(user));
    drafts = value;
  }

  res.json({
    total: row.total,
    acknowledged: row.acknowledged,
    pending: row.total - row.acknowledged,
    reviewOverdue: row.reviewOverdue,
    drafts,
  });
}

/** The owner must be an active Admin, or an Editor who can edit the guideline's category (D-10). */
async function requireValidOwner(companyId: number, ownerId: number, categoryId: number) {
  const [owner] = await db
    .select({ id: users.id, companyId: users.companyId, role: users.role, status: users.status })
    .from(users)
    .where(and(eq(users.id, ownerId), eq(users.companyId, companyId)));
  if (!owner || owner.status !== 'active' || !can(owner, 'guidelines.edit')) {
    throw new HttpError(400, 'Owner must be a member of your company who can edit guidelines');
  }
  if (!canEditCategory(await loadScope(owner), categoryId)) {
    throw new HttpError(
      400,
      "The owner can't edit guidelines in this category. Add them to its editor group first.",
    );
  }
}

/**
 * Where a new guideline goes: the requested category if the user may edit it; otherwise the
 * default category, or the first one they can edit.
 */
async function resolveCategoryForNewGuideline(scope: AccessScope, categoryId: number | undefined) {
  if (categoryId) {
    const category = await requireCompanyCategory(scope.companyId, categoryId);
    // A category they can't see answers like one that doesn't exist.
    if (!canSeeCategory(scope, category.id)) throw new HttpError(400, 'Category not found');
    if (!canEditCategory(scope, category.id)) {
      throw new HttpError(
        403,
        "You can't add guidelines to this category. Ask an admin to add you to its editor group.",
      );
    }
    return category;
  }
  const fallback = await getOrCreateDefaultCategory(scope.companyId);
  if (canEditCategory(scope, fallback.id)) return fallback;
  const [first] = await db
    .select()
    .from(guidelineCategories)
    .where(
      and(
        eq(guidelineCategories.companyId, scope.companyId),
        editableCategoryWhere(scope, guidelineCategories.id),
      ),
    )
    .orderBy(asc(guidelineCategories.position), asc(guidelineCategories.id))
    .limit(1);
  if (!first) {
    throw new HttpError(
      403,
      "You can't add guidelines to any category yet. Ask an admin to add you to a category's editor group.",
    );
  }
  return first;
}

/** Creates a guideline. `publish=false` keeps it as a draft only its editors can see. */
export async function upload(req: Request, res: Response) {
  const user = await scopeFor(req);
  const { title, description, reviewDate, categoryId, changeSummary } = readGuidelineFields(
    req.body,
  );
  const publish = (req.body as { publish?: unknown } | undefined)?.publish !== 'false';
  const file = req.file;

  if (!title || !file) {
    return res.status(400).json({ error: 'Title and file are required' });
  }

  const category = await resolveCategoryForNewGuideline(user, categoryId);

  const { guideline } = await createGuidelineWithVersion({
    user,
    categoryId: category.id,
    title,
    description: description ?? null,
    reviewDate: parseOptionalDate(reviewDate),
    file,
    publish,
    changeSummary,
  });

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: publish ? 'guideline.uploaded' : 'guideline.draft_created',
    entityType: 'guideline',
    entityId: guideline.id,
    metadata: { title: guideline.title, category: category.name },
  });

  res.status(201).json(await presentGuideline(user, guideline.id));
}

export async function download(req: Request, res: Response) {
  const row = await loadGuidelineForUser(req);
  const version = await shownVersion(row);
  await sendStoredFile(res, { ...version, title: row.title }, 'download');
}

export async function preview(req: Request, res: Response) {
  const row = await loadGuidelineForUser(req);
  const version = await shownVersion(row);
  await sendStoredFile(res, { ...version, title: row.title }, 'preview');
}

/** Edit details (not versioned): title, description, review date, category, (admins) owner. Audit-logged. */
export async function update(req: Request, res: Response) {
  const user = await scopeFor(req);
  const row = await loadGuidelineForUser(req);
  const fields = readGuidelineFields(req.body);

  if (!canEditGuideline(user, row)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (!fields.title) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const changes: Partial<typeof guidelines.$inferInsert> = {
    title: fields.title,
    description: fields.description ?? null,
    reviewDate: parseOptionalDate(fields.reviewDate),
  };

  if (fields.categoryId !== undefined && fields.categoryId !== row.categoryId) {
    await requireCompanyCategory(user.companyId, fields.categoryId);
    if (!canSeeCategory(user, fields.categoryId)) throw new HttpError(400, 'Category not found');
    // Moving needs edit rights in both categories.
    if (!canEditCategory(user, fields.categoryId)) {
      throw new HttpError(403, "You can't move guidelines into that category");
    }
    changes.categoryId = fields.categoryId;
  }

  if (fields.ownerId !== undefined && fields.ownerId !== row.ownerId) {
    // Handing a guideline to someone else is an admin decision.
    if (!can(user, 'guidelines.editAny'))
      throw new HttpError(403, 'Only admins can change the owner');
    changes.ownerId = fields.ownerId;
  }
  // The owner must be able to edit the guideline's (possibly new) category.
  if (changes.ownerId !== undefined || changes.categoryId !== undefined) {
    await requireValidOwner(
      user.companyId,
      changes.ownerId ?? row.ownerId,
      changes.categoryId ?? row.categoryId,
    );
  }

  const normalize = (v: unknown) => (v instanceof Date ? v.toISOString() : (v ?? null));
  const diff = Object.fromEntries(
    Object.entries(changes)
      .filter(([key, value]) => normalize(row[key as keyof GuidelineRow]) !== normalize(value))
      .map(([key, value]) => [
        key,
        { from: row[key as keyof GuidelineRow] ?? null, to: value ?? null },
      ]),
  );

  const [updated] = await db
    .update(guidelines)
    .set({ ...changes, updatedAt: new Date() })
    .where(eq(guidelines.id, row.id))
    .returning();

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'guideline.updated',
    entityType: 'guideline',
    entityId: row.id,
    metadata: { changes: diff },
  });

  res.json(await presentGuideline(user, updated.id));
}

async function setArchived(req: Request, res: Response, archived: boolean) {
  const user = req.user!;
  const row = await loadGuidelineForUser(req);

  if (row.status === 'draft')
    throw new HttpError(409, 'Unpublished drafts can be discarded instead');
  if ((row.status === 'archived') === archived) {
    throw new HttpError(
      409,
      archived ? 'This guideline is already archived' : 'This guideline is not archived',
    );
  }

  const [updated] = await db
    .update(guidelines)
    .set({ status: archived ? 'archived' : 'published', archivedAt: archived ? new Date() : null })
    .where(eq(guidelines.id, row.id))
    .returning();

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: archived ? 'guideline.archived' : 'guideline.unarchived',
    entityType: 'guideline',
    entityId: row.id,
    metadata: { title: row.title },
  });

  res.json(await presentGuideline(await scopeFor(req), updated.id));
}

export const archive = (req: Request, res: Response) => setArchived(req, res, true);
export const unarchive = (req: Request, res: Response) => setArchived(req, res, false);

/** Permanent delete (Admins). The UI only offers it for archived guidelines, with typed confirmation. */
export async function remove(req: Request, res: Response) {
  const id = parseId(req.params.id);

  const { row, versionFiles } = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(guidelines).where(eq(guidelines.id, id)).for('update');

    // Other companies' guidelines don't exist as far as this user is concerned.
    if (!row || row.companyId !== req.user!.companyId) throw new HttpError(404, 'Not found');

    const versions = await tx
      .select({ filePath: guidelineVersions.filePath })
      .from(guidelineVersions)
      .where(eq(guidelineVersions.guidelineId, id));

    // Cascades to versions, their texts and acknowledgments.
    await tx.delete(guidelines).where(eq(guidelines.id, id));

    return { row, versionFiles: versions.map((v) => v.filePath) };
  });

  // Only after commit: remove every version's file (defect D5).
  await deleteUnreferencedFiles(versionFiles);

  await recordAuditLog({
    companyId: req.user!.companyId,
    userId: req.user!.id,
    action: 'guideline.deleted',
    entityType: 'guideline',
    entityId: id,
    metadata: { title: row.title },
  });

  res.status(204).end();
}

/** People who may own a guideline (owner picker): Admins, and Editors who can edit `?categoryId`. */
export async function listOwnerCandidates(req: Request, res: Response) {
  const user = req.user!;
  const categoryId = optionalId(req.query.categoryId, 'Category');
  const rows = await db
    .select({
      id: users.id,
      companyId: users.companyId,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.companyId, user.companyId), eq(users.status, 'active')))
    .orderBy(asc(users.email));
  const candidates = [];
  for (const row of rows) {
    if (!can(row, 'guidelines.edit')) continue;
    if (categoryId && !canEditCategory(await loadScope(row), categoryId)) continue;
    candidates.push({ id: row.id, email: row.email, name: row.name, role: row.role });
  }
  res.json(candidates);
}

/**
 * GET /:id/access: who can see and edit this guideline, and why (Access tab, M5).
 * Lists active people in its audience with the reason (everyone, Admin, or their groups).
 */
export async function access(req: Request, res: Response) {
  const scope = await scopeFor(req);
  const guideline = await loadGuidelineForUser(req);
  const [category] = await db
    .select({
      id: guidelineCategories.id,
      name: guidelineCategories.name,
      visibility: guidelineCategories.visibility,
    })
    .from(guidelineCategories)
    .where(eq(guidelineCategories.id, guideline.categoryId));

  const groupLinks = async (table: typeof categoryAccess | typeof categoryEditors) =>
    db
      .select({ id: groups.id, name: groups.name })
      .from(table)
      .innerJoin(groups, eq(groups.id, table.groupId))
      .where(eq(table.categoryId, category.id))
      .orderBy(asc(groups.name));
  const accessGroups = await groupLinks(categoryAccess);
  const editorGroups = await groupLinks(categoryEditors);
  const openingGroups = new Set([...accessGroups, ...editorGroups].map((g) => g.id));
  const editingGroups = new Set(editorGroups.map((g) => g.id));

  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role })
    .from(users)
    .where(and(eq(users.companyId, guideline.companyId), eq(users.status, 'active')))
    .orderBy(asc(users.email));
  const memberships = await groupsByUser(
    guideline.companyId,
    people.map((p) => p.id),
  );

  const audience = [];
  for (const person of people) {
    const theirGroups = memberships.get(person.id) ?? [];
    const via = theirGroups.filter((g) => openingGroups.has(g.id)).map((g) => g.name);
    const admin = can(person, 'guidelines.editAny');
    const open = category.visibility === 'everyone' || !scope.enforceVisibility;
    const sees = admin || open || via.length > 0;
    if (!sees) continue;
    audience.push({
      ...person,
      reason: admin ? 'admin' : open ? 'everyone' : 'group',
      via,
      canEdit:
        admin ||
        (can(person, 'guidelines.edit') && theirGroups.some((g) => editingGroups.has(g.id))),
    });
  }

  res.json({ category, enforced: scope.enforceVisibility, accessGroups, editorGroups, audience });
}

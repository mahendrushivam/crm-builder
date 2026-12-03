import type { Request, Response } from 'express';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import {
  categoryAccess,
  categoryEditors,
  groupMembers,
  groups,
  guidelineCategories,
  users,
} from '../../../db/schema.js';
import { isRole } from '../../../auth/permissions.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { HttpError, isUniqueViolation } from '../../../lib/http.js';
import { optionalId } from '../guidelines/guidelines.controller.js';
import { optionalString, parseId } from '../../../lib/validate.js';
import { accessPreview, readGroupIds } from './groups.service.js';

const MAX_NAME_LENGTH = 100;

function readName(value: unknown, required: boolean): string | undefined {
  const name = optionalString(value, 'Name', { maxLength: MAX_NAME_LENGTH })?.trim();
  if (required && !name) throw new HttpError(400, 'Name is required');
  if (name === '') throw new HttpError(400, 'Name is required');
  return name;
}

async function loadGroup(req: Request) {
  const id = parseId(req.params.id);
  const [group] = await db
    .select()
    .from(groups)
    .where(and(eq(groups.id, id), eq(groups.companyId, req.user!.companyId)));
  if (!group) throw new HttpError(404, 'Not found');
  return group;
}

/** Member ids must be people in this company. */
async function requireCompanyUsers(companyId: number, ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(eq(users.companyId, companyId), inArray(users.id, ids)));
  if (rows.length !== ids.length) throw new HttpError(400, 'Unknown member');
  return rows;
}

/** GET /api/groups: every group with its members and the categories it opens or edits. */
export async function list(req: Request, res: Response) {
  const companyId = req.user!.companyId;
  const rows = await db
    .select()
    .from(groups)
    .where(eq(groups.companyId, companyId))
    .orderBy(asc(groups.name));
  const ids = rows.map((g) => g.id);

  const members = ids.length
    ? await db
        .select({
          groupId: groupMembers.groupId,
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          status: users.status,
        })
        .from(groupMembers)
        .innerJoin(users, eq(users.id, groupMembers.userId))
        .where(inArray(groupMembers.groupId, ids))
        .orderBy(asc(users.email))
    : [];
  const categoryLinks = async (table: typeof categoryAccess | typeof categoryEditors) =>
    ids.length
      ? db
          .select({
            groupId: table.groupId,
            id: guidelineCategories.id,
            name: guidelineCategories.name,
          })
          .from(table)
          .innerJoin(guidelineCategories, eq(guidelineCategories.id, table.categoryId))
          .where(inArray(table.groupId, ids))
          .orderBy(asc(guidelineCategories.position))
      : [];
  const sees = await categoryLinks(categoryAccess);
  const edits = await categoryLinks(categoryEditors);
  const pick = <T extends { groupId: number }>(list: T[], groupId: number) =>
    list.filter((item) => item.groupId === groupId).map(({ groupId: _groupId, ...rest }) => rest);

  res.json(
    rows.map((group) => ({
      id: group.id,
      name: group.name,
      createdAt: group.createdAt,
      members: pick(members, group.id),
      canSee: pick(sees, group.id),
      canEdit: pick(edits, group.id),
    })),
  );
}

/** POST /api/groups { name, memberIds? } */
export async function create(req: Request, res: Response) {
  const actor = req.user!;
  const name = readName(req.body?.name, true)!;
  const memberIds = readGroupIds(req.body?.memberIds, 'memberIds') ?? [];
  await requireCompanyUsers(actor.companyId, memberIds);

  let group;
  try {
    group = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(groups)
        .values({ companyId: actor.companyId, name })
        .returning();
      if (memberIds.length) {
        await tx
          .insert(groupMembers)
          .values(memberIds.map((userId) => ({ groupId: created.id, userId })));
      }
      return created;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, 'A group with this name already exists');
    throw err;
  }

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'group.created',
    entityType: 'group',
    entityId: group.id,
    metadata: { name, members: memberIds.length },
  });
  res.status(201).json({ ...group, members: memberIds.length });
}

/** PATCH /api/groups/:id { name?, memberIds? } (memberIds replaces the members). */
export async function update(req: Request, res: Response) {
  const actor = req.user!;
  const group = await loadGroup(req);
  const name = readName(req.body?.name, false);
  const memberIds = readGroupIds(req.body?.memberIds, 'memberIds');
  if (name === undefined && memberIds === undefined) throw new HttpError(400, 'Nothing to update');
  const members = memberIds ? await requireCompanyUsers(actor.companyId, memberIds) : [];

  try {
    await db.transaction(async (tx) => {
      if (name !== undefined && name !== group.name) {
        await tx.update(groups).set({ name }).where(eq(groups.id, group.id));
      }
      if (memberIds) {
        await tx.delete(groupMembers).where(eq(groupMembers.groupId, group.id));
        if (memberIds.length) {
          await tx
            .insert(groupMembers)
            .values(memberIds.map((userId) => ({ groupId: group.id, userId })));
        }
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, 'A group with this name already exists');
    throw err;
  }

  if (name !== undefined && name !== group.name) {
    await recordAuditLog({
      companyId: actor.companyId,
      userId: actor.id,
      action: 'group.renamed',
      entityType: 'group',
      entityId: group.id,
      metadata: { from: group.name, to: name },
    });
  }
  if (memberIds) {
    await recordAuditLog({
      companyId: actor.companyId,
      userId: actor.id,
      action: 'group.members_changed',
      entityType: 'group',
      entityId: group.id,
      metadata: { name: name ?? group.name, members: members.map((m) => m.email).sort() },
    });
  }
  res.status(204).end();
}

/** DELETE /api/groups/:id. Restricted categories that only this group opened become Admin-only. */
export async function remove(req: Request, res: Response) {
  const actor = req.user!;
  const group = await loadGroup(req);
  await db.delete(groups).where(eq(groups.id, group.id));
  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'group.deleted',
    entityType: 'group',
    entityId: group.id,
    metadata: { name: group.name },
  });
  res.status(204).end();
}

/**
 * GET /api/groups/access-preview?role=viewer&groupIds=1,2   or   ?userId=7
 * What someone would see and edit (invite modal, "Preview access as…").
 */
export async function preview(req: Request, res: Response) {
  const companyId = req.user!.companyId;
  const userId = optionalId(req.query.userId, 'User');
  if (userId) {
    const [person] = await db
      .select({ id: users.id, role: users.role, email: users.email, name: users.name })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.companyId, companyId)));
    if (!person) throw new HttpError(404, 'Not found');
    const memberships = await db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(eq(groupMembers.userId, person.id));
    const result = await accessPreview(
      companyId,
      person.role,
      memberships.map((m) => m.groupId),
    );
    return res.json({
      ...result,
      person: { id: person.id, email: person.email, name: person.name },
    });
  }

  const role =
    typeof req.query.role === 'string' && isRole(req.query.role) ? req.query.role : 'viewer';
  const raw =
    typeof req.query.groupIds === 'string' && req.query.groupIds
      ? req.query.groupIds.split(',')
      : [];
  const groupIds = raw.map((id) => optionalId(id, 'Group')!).filter(Boolean);
  const owned = groupIds.length
    ? await db
        .select({ id: groups.id })
        .from(groups)
        .where(and(eq(groups.companyId, companyId), inArray(groups.id, groupIds)))
    : [];
  if (owned.length !== new Set(groupIds).size) throw new HttpError(400, 'Unknown group');
  res.json(await accessPreview(companyId, role, groupIds));
}

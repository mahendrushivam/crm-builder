import type { Request, Response } from 'express';
import { and, asc, count, desc, eq, gt, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import {
  auditLogs,
  companies,
  groupMembers,
  groups,
  guidelines,
  invitations,
  users,
} from '../../../db/schema.js';
import { legacyUserCreateEnabled, mailConfig } from '../../../env.js';
import { isFeatureEnabled } from '../../../lib/features.js';
import { can, isRole } from '../../../auth/permissions.js';
import { hashPassword } from '../../../lib/password.js';
import { parsePagination } from '../../../lib/pagination.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { displayName } from '../../../lib/displayName.js';
import { enqueueEmail, nudgeOutbox } from '../../../lib/mail/outbox.js';
import { roleChangedEmail } from '../../../lib/mail/templates.js';
import { HttpError, isUniqueViolation } from '../../../lib/http.js';
import { escapeLike, optionalEmail, optionalString, parseId } from '../../../lib/validate.js';
import { readName } from '../../auth/auth.controller.js';
import { sendPasswordReset } from '../../auth/passwordReset.js';
import {
  assertAnotherActiveAdmin,
  findMember,
  upToDateGuidelineCount,
  visibleGuidelineCount,
} from './members.service.js';
import {
  groupsByUser,
  readGroupIds,
  requireCompanyGroups,
  setUserGroups,
} from '../groups/groups.service.js';
import { optionalId } from '../guidelines/guidelines.controller.js';

/** Columns of the team list. `enforced`: whether restricted categories apply (scoped_access). */
const memberColumns = (enforced: boolean) => ({
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  status: users.status,
  lastActiveAt: users.lastActiveAt,
  deactivatedAt: users.deactivatedAt,
  createdAt: users.createdAt,
  acknowledgedCount: upToDateGuidelineCount(enforced),
  /** Published guidelines they can see (M5): the denominator for acknowledgedCount. */
  visibleGuidelines: visibleGuidelineCount(enforced),
});

async function registrantId(companyId: number): Promise<number | null> {
  const [row] = await db
    .select({ userId: auditLogs.userId })
    .from(auditLogs)
    .where(and(eq(auditLogs.companyId, companyId), eq(auditLogs.action, 'company.registered')))
    .limit(1);
  return row?.userId ?? null;
}

async function presentMember(companyId: number, id: number) {
  const enforced = await isFeatureEnabled('scoped_access', companyId);
  const [row] = await db.select(memberColumns(enforced)).from(users).where(eq(users.id, id));
  const groupMap = await groupsByUser(companyId, [id]);
  return {
    ...row,
    groups: groupMap.get(id) ?? [],
    registeredCompany: (await registrantId(companyId)) === id,
  };
}

/**
 * GET /api/users?search=&role=&status=&page=&pageSize=
 * Team list (mock 07). Admins also get pending-invitation counts and the one-time role-migration notice.
 */
export async function list(req: Request, res: Response) {
  const user = req.user!;
  const { page, pageSize, offset } = parsePagination(req.query);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 255) : '';
  const role = typeof req.query.role === 'string' && isRole(req.query.role) ? req.query.role : null;
  const status =
    req.query.status === 'active' || req.query.status === 'deactivated' ? req.query.status : null;

  const conditions: SQL[] = [eq(users.companyId, user.companyId)];
  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    conditions.push(or(ilike(users.email, pattern), ilike(users.name, pattern))!);
  }
  if (role) conditions.push(eq(users.role, role));
  if (status) conditions.push(eq(users.status, status));
  const groupId = optionalId(req.query.groupId, 'Group');
  if (groupId) {
    conditions.push(
      sql`${users.id} in (select ${groupMembers.userId} from ${groupMembers} where ${groupMembers.groupId} = ${groupId})`,
    );
  }
  const where = and(...conditions);

  const [{ total }] = await db.select({ total: count() }).from(users).where(where);
  const rows = await db
    .select(memberColumns(await isFeatureEnabled('scoped_access', user.companyId)))
    .from(users)
    .where(where)
    .orderBy(sql`${users.status} = 'active' desc`, asc(users.createdAt), asc(users.id))
    .limit(pageSize)
    .offset(offset);

  const [counts] = await db
    .select({
      active: sql<number>`count(*) filter (where ${users.status} = 'active')`.mapWith(Number),
      deactivated: sql<number>`count(*) filter (where ${users.status} = 'deactivated')`.mapWith(
        Number,
      ),
    })
    .from(users)
    .where(eq(users.companyId, user.companyId));
  const [{ published }] = await db
    .select({ published: count() })
    .from(guidelines)
    .where(and(eq(guidelines.companyId, user.companyId), eq(guidelines.status, 'published')));

  const manage = can(user, 'team.manage');
  let pendingInvitations: number | null = null;
  let roleMigration = null;
  if (manage) {
    const [{ pending }] = await db
      .select({ pending: count() })
      .from(invitations)
      .where(
        and(
          eq(invitations.companyId, user.companyId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      );
    pendingInvitations = pending;
    const [migration] = await db
      .select({ id: auditLogs.id, createdAt: auditLogs.createdAt, metadata: auditLogs.metadata })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.companyId, user.companyId), eq(auditLogs.action, 'team.roles_migrated')),
      )
      .orderBy(desc(auditLogs.id))
      .limit(1);
    roleMigration = migration ?? null;
  }

  const [{ groupCount }] = await db
    .select({ groupCount: count() })
    .from(groups)
    .where(eq(groups.companyId, user.companyId));
  const registrant = await registrantId(user.companyId);
  const groupMap = await groupsByUser(
    user.companyId,
    rows.map((r) => r.id),
  );
  res.json({
    items: rows.map((row) => ({
      ...row,
      groups: groupMap.get(row.id) ?? [],
      registeredCompany: row.id === registrant,
    })),
    total,
    page,
    pageSize,
    publishedGuidelines: published,
    stats: {
      active: counts.active,
      deactivated: counts.deactivated,
      pendingInvitations,
      groups: groupCount,
    },
    roleMigration,
  });
}

/** PATCH /api/users/:id { role?, name? } */
export async function update(req: Request, res: Response) {
  const actor = req.user!;
  const id = parseId(req.params.id);
  const roleInput = optionalString(req.body?.role, 'Role');
  const name = readName(req.body?.name);

  if (roleInput !== undefined && !isRole(roleInput)) {
    return res.status(400).json({ error: 'Role must be admin, editor or viewer' });
  }
  if (roleInput === undefined && name === undefined) {
    return res.status(400).json({ error: 'Nothing to update' });
  }
  if (roleInput !== undefined && id === actor.id) {
    return res.status(400).json({ error: "You can't change your own role. Ask another admin." });
  }

  const target = await findMember(actor.companyId, id);
  const newRole = roleInput && isRole(roleInput) ? roleInput : undefined;

  const roleChanged = newRole !== undefined && newRole !== target.role;
  await db.transaction(async (tx) => {
    if (newRole && target.role === 'admin' && newRole !== 'admin' && target.status === 'active') {
      await assertAnotherActiveAdmin(tx, actor.companyId, target.id, 'demote');
    }
    const [updated] = await tx
      .update(users)
      .set({
        ...(newRole ? { role: newRole } : {}),
        ...(name !== undefined ? { name: name || null } : {}),
      })
      .where(eq(users.id, target.id))
      .returning();
    // Tell them, so a new role (or a lost one) is never a surprise.
    if (roleChanged && updated.status === 'active') {
      const [company] = await tx
        .select({ name: companies.name })
        .from(companies)
        .where(eq(companies.id, actor.companyId));
      const [admin] = await tx
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, actor.id));
      await enqueueEmail(tx, {
        companyId: actor.companyId,
        kind: 'role_changed',
        to: updated.email,
        related: { type: 'user', id: updated.id },
        message: roleChangedEmail({
          companyName: company.name,
          recipientName: displayName(updated),
          changedBy: displayName(admin),
          role: newRole!,
          url: mailConfig().appBaseUrl,
        }),
      });
    }
  });
  if (roleChanged) nudgeOutbox();

  if (roleChanged) {
    await recordAuditLog({
      companyId: actor.companyId,
      userId: actor.id,
      action: 'user.role_changed',
      entityType: 'user',
      entityId: target.id,
      metadata: { email: target.email, from: target.role, to: newRole },
    });
  }

  res.json(await presentMember(actor.companyId, target.id));
}

/** POST /api/users/:id/deactivate: signs them out now; keeps their history (D10). */
export async function deactivate(req: Request, res: Response) {
  const actor = req.user!;
  const id = parseId(req.params.id);
  if (id === actor.id) {
    return res.status(400).json({ error: "You can't deactivate your own account" });
  }
  const target = await findMember(actor.companyId, id);

  if (target.status !== 'deactivated') {
    await db.transaction(async (tx) => {
      if (target.role === 'admin')
        await assertAnotherActiveAdmin(tx, actor.companyId, target.id, 'deactivate');
      await tx
        .update(users)
        .set({
          status: 'deactivated',
          deactivatedAt: new Date(),
          sessionVersion: sql`${users.sessionVersion} + 1`,
        })
        .where(eq(users.id, target.id));
    });
    await recordAuditLog({
      companyId: actor.companyId,
      userId: actor.id,
      action: 'user.deactivated',
      entityType: 'user',
      entityId: target.id,
      metadata: { email: target.email },
    });
  }

  res.json(await presentMember(actor.companyId, target.id));
}

export async function reactivate(req: Request, res: Response) {
  const actor = req.user!;
  const target = await findMember(actor.companyId, parseId(req.params.id));

  if (target.status !== 'active') {
    await db
      .update(users)
      .set({ status: 'active', deactivatedAt: null })
      .where(eq(users.id, target.id));
    await recordAuditLog({
      companyId: actor.companyId,
      userId: actor.id,
      action: 'user.reactivated',
      entityType: 'user',
      entityId: target.id,
      metadata: { email: target.email },
    });
  }

  res.json(await presentMember(actor.companyId, target.id));
}

/** PUT /api/users/:id/groups { groupIds }: replaces someone's groups (mock 07 "Edit groups"). */
export async function setGroups(req: Request, res: Response) {
  const actor = req.user!;
  const target = await findMember(actor.companyId, parseId(req.params.id));
  const groupIds = readGroupIds(req.body?.groupIds);
  if (!groupIds) throw new HttpError(400, 'groupIds is required');

  const chosen = await db.transaction(async (tx) => {
    const rows = await requireCompanyGroups(tx, actor.companyId, groupIds);
    await setUserGroups(tx, target.id, groupIds);
    return rows;
  });

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'user.groups_changed',
    entityType: 'user',
    entityId: target.id,
    metadata: { email: target.email, groups: chosen.map((g) => g.name).sort() },
  });
  res.json(await presentMember(actor.companyId, target.id));
}

/** POST /api/users/:id/password-reset: emails them a reset link. Admins never see or set passwords. */
export async function sendReset(req: Request, res: Response) {
  const actor = req.user!;
  const target = await findMember(actor.companyId, parseId(req.params.id));
  if (target.status !== 'active') {
    throw new HttpError(409, 'Reactivate this person before sending a password reset');
  }
  const [admin] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, actor.id));

  await sendPasswordReset(target, admin ? displayName(admin) : null);
  nudgeOutbox();

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'user.password_reset_sent',
    entityType: 'user',
    entityId: target.id,
    metadata: { email: target.email },
  });

  res.status(202).json({ message: `Password reset email sent to ${target.email}` });
}

/**
 * POST /api/users { email, password, role }: the pre-M4 way to add someone with an admin-chosen
 * password. Retired in favour of invitations; kept behind LEGACY_USER_CREATE for the rollout.
 */
export async function create(req: Request, res: Response) {
  if (!legacyUserCreateEnabled()) {
    return res.status(410).json({
      error:
        'Adding people with a password has been replaced by invitations. Use "Invite members".',
    });
  }

  const email = optionalEmail(req.body?.email);
  const password = optionalString(req.body?.password, 'Password', { maxLength: 200 });
  const role = optionalString(req.body?.role, 'Role') ?? 'viewer';

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (!isRole(role)) {
    return res.status(400).json({ error: 'Role must be admin, editor or viewer' });
  }

  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) {
    return res.status(409).json({ error: 'A user with this email already exists' });
  }

  let user;
  try {
    [user] = await db
      .insert(users)
      .values({
        companyId: req.user!.companyId,
        email,
        passwordHash: await hashPassword(password),
        role,
      })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: 'A user with this email already exists' });
    }
    throw err;
  }

  await recordAuditLog({
    companyId: req.user!.companyId,
    userId: req.user!.id,
    action: 'user.created',
    entityType: 'user',
    entityId: user.id,
    metadata: { email: user.email, role: user.role },
  });

  res.status(201).json(await presentMember(req.user!.companyId, user.id));
}

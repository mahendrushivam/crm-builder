import type { Request, Response } from 'express';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../../db/index.js';
import {
  companies,
  emailOutbox,
  groupMembers,
  invitationGroups,
  invitations,
  users,
} from '../../../db/schema.js';
import { readGroupIds, requireCompanyGroups } from '../groups/groups.service.js';
import { isRole } from '../../../auth/permissions.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { HttpError, isUniqueViolation } from '../../../lib/http.js';
import { MAX_ATTEMPTS, nudgeOutbox } from '../../../lib/mail/outbox.js';
import { hashPassword } from '../../../lib/password.js';
import { displayName } from '../../../lib/displayName.js';
import { optionalEmail, optionalString, parseId } from '../../../lib/validate.js';
import { readName } from '../../auth/auth.controller.js';
import { startSession, toSessionUser } from '../../auth/session.js';
import {
  INVITATION_TTL_MS,
  MAX_EMAILS_PER_REQUEST,
  MAX_MESSAGE_LENGTH,
  MAX_SENDS_PER_DAY,
  checkEmail,
  checkMessage,
  generateInvitationToken,
  hashInvitationToken,
  invitationState,
  inviteUrl,
  invitationGroupsOf,
  issueInvitation,
  queueInvitationEmail,
  type Invitation,
} from './invitations.service.js';

const inviters = alias(users, 'inviters');

/** Delivery problems an Admin should act on (mock 13 "Needs attention"). */
const ATTENTION_STATUSES = ['bounced', 'blocked', 'complained', 'failed'];

function readEmails(value: unknown): string[] {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\s,;]+/)
      : null;
  if (!list) throw new HttpError(400, 'Provide at least one email address');
  const emails: string[] = [];
  for (const item of list) {
    const email = optionalEmail(item, 'Email');
    if (email && !emails.includes(email)) emails.push(email);
  }
  if (emails.length === 0) throw new HttpError(400, 'Provide at least one email address');
  if (emails.length > MAX_EMAILS_PER_REQUEST) {
    throw new HttpError(400, `You can invite up to ${MAX_EMAILS_PER_REQUEST} people at a time`);
  }
  return emails;
}

function readMessage(value: unknown): string | null {
  const message = optionalString(value, 'Message', { maxLength: MAX_MESSAGE_LENGTH })?.trim();
  return message ? message : null;
}

async function companyName(companyId: number) {
  const [company] = await db
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, companyId));
  return company.name;
}

type ResultStatus =
  'invited' | 'will_invite' | 'already_member' | 'pending' | 'unavailable' | 'invalid';

/**
 * POST /api/invitations { emails[], role, message?, dryRun?, send? }
 * Per-email results (mock 08). `dryRun` only checks; `send: false` ("copy invite link instead")
 * creates one invitation without emailing it and returns its link.
 */
export async function create(req: Request, res: Response) {
  const actor = req.user!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const emails = readEmails(body.emails);
  const role = body.role === undefined ? 'viewer' : body.role;
  if (!isRole(role)) throw new HttpError(400, 'Role must be admin, editor or viewer');
  const message = readMessage(body.message);
  const groupIds = readGroupIds(body.groupIds) ?? [];
  await requireCompanyGroups(db, actor.companyId, groupIds);
  const dryRun = body.dryRun === true;
  const send = body.send !== false;
  if (!send && emails.length !== 1) throw new HttpError(400, 'Copy one invite link at a time');

  const name = await companyName(actor.companyId);
  const results: Array<{
    email: string;
    status: ResultStatus;
    message?: string;
    invitationId?: number;
  }> = [];
  let link: string | undefined;

  for (const email of emails) {
    try {
      const outcome = await db.transaction(async (tx) => {
        const check = await checkEmail(tx, actor.companyId, email);
        if (check.status !== 'invitable') return { status: check.status };
        if (dryRun) return { status: 'will_invite' as const };
        const { invitation, token } = await issueInvitation(tx, {
          companyId: actor.companyId,
          invitedBy: actor.id,
          email,
          role,
          message,
          reuse: check.reuse,
          send,
          groupIds,
        });
        return { status: 'invited' as const, invitation, token };
      });
      if (outcome.status === 'invited' && 'invitation' in outcome) {
        results.push({ email, status: 'invited', invitationId: outcome.invitation.id });
        if (!send) link = inviteUrl(outcome.token);
        await recordAuditLog({
          companyId: actor.companyId,
          userId: actor.id,
          action: 'invitation.sent',
          entityType: 'invitation',
          entityId: outcome.invitation.id,
          metadata: { email, role, delivery: send ? 'email' : 'link' },
        });
      } else if (outcome.status === 'will_invite') {
        results.push({ email, status: 'will_invite' });
      } else {
        results.push({
          email,
          status: outcome.status,
          message: checkMessage(outcome.status, email, name),
        });
      }
    } catch (err) {
      // Lost a race with another invitation for the same address.
      if (!isUniqueViolation(err)) throw err;
      results.push({ email, status: 'pending', message: checkMessage('pending', email, name) });
    }
  }

  if (!dryRun && send) nudgeOutbox();
  const invited = results.filter((r) => r.status === 'invited').length;
  res
    .status(dryRun || invited === 0 ? 200 : 201)
    .json({ results, invited, ...(link ? { inviteUrl: link } : {}) });
}

type Filter = 'open' | 'attention' | 'expired' | 'revoked';

/** GET /api/invitations?filter=open|attention|expired|revoked (mock 13). */
export async function list(req: Request, res: Response) {
  const actor = req.user!;
  const filter: Filter = ['attention', 'expired', 'revoked'].includes(String(req.query.filter))
    ? (req.query.filter as Filter)
    : 'open';
  const now = new Date();

  const rows = await db
    .select({
      invitation: invitations,
      inviter: { id: inviters.id, email: inviters.email, name: inviters.name },
    })
    .from(invitations)
    .innerJoin(inviters, eq(inviters.id, invitations.invitedBy))
    .where(and(eq(invitations.companyId, actor.companyId), isNull(invitations.acceptedAt)))
    .orderBy(desc(invitations.createdAt), desc(invitations.id));

  const ids = rows.map((r) => r.invitation.id);
  const deliveries = ids.length
    ? await db.execute<{
        related_id: number;
        status: string;
        attempts: number;
        last_error: string | null;
        next_attempt_at: string;
        created_at: string;
        sent_at: string | null;
        delivered_at: string | null;
        last_event_at: string | null;
        sends_today: number;
      }>(sql`
        SELECT DISTINCT ON (o.related_id) o.related_id, o.status, o.attempts, o.last_error, o.next_attempt_at,
          o.created_at, o.sent_at, o.delivered_at, o.last_event_at,
          (SELECT count(*)::int FROM email_outbox c WHERE c.related_type = 'invitation' AND c.related_id = o.related_id
             AND c.created_at > now() - interval '24 hours') AS sends_today
        FROM email_outbox o
        WHERE o.related_type = 'invitation' AND o.related_id IN (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        )})
        ORDER BY o.related_id, o.id DESC`)
    : [];
  const deliveryFor = new Map(deliveries.map((d) => [Number(d.related_id), d]));
  const groupsFor = await invitationGroupsOf(db, ids);

  const items = rows.map(({ invitation, inviter }) => {
    const d = deliveryFor.get(invitation.id);
    const state = invitationState(invitation, now);
    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      message: invitation.message,
      state,
      createdAt: invitation.createdAt,
      lastSentAt: invitation.lastSentAt,
      expiresAt: invitation.expiresAt,
      revokedAt: invitation.revokedAt,
      invitedBy: { id: inviter.id, email: inviter.email, name: displayName(inviter) },
      groups: groupsFor.get(invitation.id) ?? [],
      delivery: d
        ? {
            status: d.status,
            attempts: d.attempts,
            maxAttempts: MAX_ATTEMPTS,
            lastError: d.last_error,
            nextAttemptAt: d.status === 'queued' ? new Date(d.next_attempt_at).toISOString() : null,
            updatedAt: new Date(
              d.last_event_at ?? d.delivered_at ?? d.sent_at ?? d.created_at,
            ).toISOString(),
          }
        : null,
      resendsLeft: Math.max(0, MAX_SENDS_PER_DAY - (d?.sends_today ?? 0)),
    };
  });

  const needsAttention = (i: (typeof items)[number]) =>
    i.state === 'pending' &&
    i.delivery !== null &&
    (ATTENTION_STATUSES.includes(i.delivery.status) ||
      (i.delivery.status === 'queued' && i.delivery.attempts > 0));
  const groups: Record<Filter, typeof items> = {
    open: items.filter((i) => i.state === 'pending'),
    attention: items.filter(needsAttention),
    expired: items.filter((i) => i.state === 'expired'),
    revoked: items.filter((i) => i.state === 'revoked' || i.state === 'declined').slice(0, 100),
  };

  res.json({
    items: groups[filter],
    counts: {
      open: groups.open.length,
      attention: groups.attention.length,
      expired: groups.expired.length,
      revoked: groups.revoked.length,
    },
  });
}

async function findOpenInvitation(companyId: number, id: number): Promise<Invitation> {
  const [invitation] = await db
    .select()
    .from(invitations)
    .where(and(eq(invitations.id, id), eq(invitations.companyId, companyId)));
  if (!invitation) throw new HttpError(404, 'Invitation not found');
  if (invitation.acceptedAt) throw new HttpError(409, 'This invitation has already been accepted');
  if (invitation.revokedAt)
    throw new HttpError(409, 'This invitation was revoked. Send a new one instead.');
  return invitation;
}

async function sendsToday(invitationId: number): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailOutbox)
    .where(
      and(
        eq(emailOutbox.relatedType, 'invitation'),
        eq(emailOutbox.relatedId, invitationId),
        gt(emailOutbox.createdAt, sql`now() - interval '24 hours'`),
      ),
    );
  return n;
}

/**
 * POST /api/invitations/:id/resend { email? }
 * Issues a new link (the old one stops working) and emails it. `email` fixes a typo ("Fix & resend").
 */
export async function resend(req: Request, res: Response) {
  const actor = req.user!;
  const invitation = await findOpenInvitation(actor.companyId, parseId(req.params.id));
  const newEmail = optionalEmail(req.body?.email);

  if ((await sendsToday(invitation.id)) >= MAX_SENDS_PER_DAY) {
    return res
      .status(429)
      .json({ error: 'This invitation has been sent too many times today. Try again tomorrow.' });
  }

  const name = await companyName(actor.companyId);
  try {
    await db.transaction(async (tx) => {
      if (newEmail && newEmail !== invitation.email) {
        const check = await checkEmail(tx, actor.companyId, newEmail, invitation.id);
        if (check.status !== 'invitable' || check.reuse) {
          const status = check.status === 'invitable' ? 'pending' : check.status;
          throw new HttpError(409, checkMessage(status, newEmail, name));
        }
      }
      const { token, tokenHash } = generateInvitationToken();
      const now = new Date();
      const [updated] = await tx
        .update(invitations)
        .set({
          email: newEmail ?? invitation.email,
          tokenHash,
          lastSentAt: now,
          expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
          invitedBy: invitation.invitedBy,
        })
        .where(eq(invitations.id, invitation.id))
        .returning();
      await queueInvitationEmail(tx, updated, token);
    });
  } catch (err) {
    if (isUniqueViolation(err))
      throw new HttpError(409, checkMessage('pending', newEmail ?? invitation.email, name));
    throw err;
  }
  nudgeOutbox();

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'invitation.resent',
    entityType: 'invitation',
    entityId: invitation.id,
    metadata: {
      email: newEmail ?? invitation.email,
      ...(newEmail && newEmail !== invitation.email ? { previousEmail: invitation.email } : {}),
    },
  });

  res.status(202).json({ message: `Invitation sent to ${newEmail ?? invitation.email}` });
}

/** POST /api/invitations/:id/link: a fresh link to share yourself (the emailed link stops working). */
export async function createLink(req: Request, res: Response) {
  const actor = req.user!;
  const invitation = await findOpenInvitation(actor.companyId, parseId(req.params.id));
  const { token, tokenHash } = generateInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  await db
    .update(invitations)
    .set({ tokenHash, expiresAt })
    .where(eq(invitations.id, invitation.id));

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'invitation.link_created',
    entityType: 'invitation',
    entityId: invitation.id,
    metadata: { email: invitation.email },
  });

  res.json({ inviteUrl: inviteUrl(token), expiresAt });
}

/** DELETE /api/invitations/:id: revoke. The link stops working immediately. */
export async function revoke(req: Request, res: Response) {
  const actor = req.user!;
  const invitation = await findOpenInvitation(actor.companyId, parseId(req.params.id));
  await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitations.id, invitation.id), isNull(invitations.revokedAt)));

  await recordAuditLog({
    companyId: actor.companyId,
    userId: actor.id,
    action: 'invitation.revoked',
    entityType: 'invitation',
    entityId: invitation.id,
    metadata: { email: invitation.email },
  });

  res.status(204).end();
}

// ---------------------------------------------------------------------------------------------
// Public endpoints (no session): the invitee's side (mock 10).
// ---------------------------------------------------------------------------------------------

function readToken(value: unknown): string {
  const token = optionalString(value, 'Token', { maxLength: 200 });
  if (!token) throw new HttpError(400, 'Invitation token is required');
  return token;
}

async function findByToken(token: string) {
  const [row] = await db
    .select({
      invitation: invitations,
      companyName: companies.name,
      inviter: { email: inviters.email, name: inviters.name },
    })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .innerJoin(inviters, eq(inviters.id, invitations.invitedBy))
    .where(eq(invitations.tokenHash, hashInvitationToken(token)));
  return row;
}

/** GET /api/invitations/lookup?token= */
export async function lookup(req: Request, res: Response) {
  const row = await findByToken(readToken(req.query.token));
  if (!row)
    return res.status(404).json({
      error: 'This invitation link is not valid. It may have been replaced by a newer one.',
    });

  const state = invitationState(row.invitation);
  if (state !== 'pending') {
    // Say what happened, but don't disclose details of a dead invitation.
    return res.json({ status: state, companyName: row.companyName });
  }
  res.json({
    status: state,
    companyName: row.companyName,
    email: row.invitation.email,
    role: row.invitation.role,
    groups: ((await invitationGroupsOf(db, [row.invitation.id])).get(row.invitation.id) ?? []).map(
      (g) => g.name,
    ),
    message: row.invitation.message,
    expiresAt: row.invitation.expiresAt,
    invitedBy: { name: displayName(row.inviter), email: row.inviter.email },
  });
}

/** POST /api/invitations/accept { token, name, password }: creates the account and signs in. */
export async function accept(req: Request, res: Response) {
  const token = readToken(req.body?.token);
  const name = readName(req.body?.name);
  const password = optionalString(req.body?.password, 'Password', { maxLength: 200 });
  if (!name) throw new HttpError(400, 'Please enter your name');
  if (!password || password.length < 8)
    throw new HttpError(400, 'Password must be at least 8 characters');
  const passwordHash = await hashPassword(password);
  const tokenHash = hashInvitationToken(token);

  let created;
  try {
    created = await db.transaction(async (tx) => {
      // Lock the invitation: two tabs accepting at once can't both create an account.
      const [invitation] = await tx
        .select()
        .from(invitations)
        .where(eq(invitations.tokenHash, tokenHash))
        .for('update');
      if (!invitation)
        throw new HttpError(
          404,
          'This invitation link is not valid. It may have been replaced by a newer one.',
        );
      const state = invitationState(invitation);
      if (state === 'accepted')
        throw new HttpError(409, 'This invitation has already been used. Sign in instead.');
      if (state === 'expired')
        throw new HttpError(410, 'This invitation has expired. Ask for a new one.');
      if (state !== 'pending') throw new HttpError(410, 'This invitation is no longer valid.');

      const [user] = await tx
        .insert(users)
        .values({
          companyId: invitation.companyId,
          email: invitation.email,
          name,
          passwordHash,
          role: invitation.role,
          lastActiveAt: new Date(),
        })
        .returning();
      await tx
        .update(invitations)
        .set({ acceptedAt: new Date(), acceptedUserId: user.id })
        .where(eq(invitations.id, invitation.id));
      // Join the groups chosen when they were invited (M5).
      const chosen = await tx
        .select({ groupId: invitationGroups.groupId })
        .from(invitationGroups)
        .where(eq(invitationGroups.invitationId, invitation.id));
      if (chosen.length) {
        await tx
          .insert(groupMembers)
          .values(chosen.map(({ groupId }) => ({ groupId, userId: user.id })));
      }
      return { user, invitation };
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new HttpError(409, 'An account with this email already exists. Sign in instead.');
    }
    throw err;
  }

  const { user, invitation } = created;
  startSession(res, user);
  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'invitation.accepted',
    entityType: 'user',
    entityId: user.id,
    metadata: { email: user.email, role: user.role, invitedBy: invitation.invitedBy },
  });

  res.status(201).json(await toSessionUser(user));
}

/** POST /api/invitations/decline { token } */
export async function decline(req: Request, res: Response) {
  const row = await findByToken(readToken(req.body?.token));
  if (!row) throw new HttpError(404, 'This invitation link is not valid.');
  if (invitationState(row.invitation) === 'pending') {
    const now = new Date();
    await db
      .update(invitations)
      .set({ revokedAt: now, declinedAt: now })
      .where(
        and(
          eq(invitations.id, row.invitation.id),
          isNull(invitations.revokedAt),
          isNull(invitations.acceptedAt),
        ),
      );
    await recordAuditLog({
      companyId: row.invitation.companyId,
      userId: null,
      action: 'invitation.declined',
      entityType: 'invitation',
      entityId: row.invitation.id,
      metadata: { email: row.invitation.email },
    });
  }
  res.status(204).end();
}

import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { companies, groups, invitationGroups, invitations, users } from '../../../db/schema.js';
import { mailConfig } from '../../../env.js';
import type { Role } from '../../../auth/permissions.js';
import { displayName } from '../../../lib/displayName.js';
import { enqueueEmail } from '../../../lib/mail/outbox.js';
import { invitationEmail } from '../../../lib/mail/templates.js';

/** Invitation rules (docs/roadmap/README.md §3.4). */

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** The first email plus 3 resends per invitation per 24 hours (mock 13). */
export const MAX_SENDS_PER_DAY = 4;
export const MAX_EMAILS_PER_REQUEST = 50;
export const MAX_MESSAGE_LENGTH = 500;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Invitation = typeof invitations.$inferSelect;

export function generateInvitationToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInvitationToken(token) };
}

export function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function inviteUrl(token: string): string {
  return `${mailConfig().appBaseUrl}/invite/${token}`;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isValidEmail(email: string): boolean {
  return email.length <= 255 && EMAIL_PATTERN.test(email);
}

export type InvitationState = 'pending' | 'expired' | 'accepted' | 'revoked' | 'declined';

export function invitationState(
  inv: Pick<Invitation, 'acceptedAt' | 'revokedAt' | 'declinedAt' | 'expiresAt'>,
  now = new Date(),
): InvitationState {
  if (inv.acceptedAt) return 'accepted';
  if (inv.declinedAt) return 'declined';
  if (inv.revokedAt) return 'revoked';
  return inv.expiresAt <= now ? 'expired' : 'pending';
}

export type EmailCheck =
  | { status: 'invitable'; reuse?: Invitation }
  | { status: 'already_member' | 'pending' | 'unavailable' | 'invalid' };

/**
 * Can this address be invited to the company? One company per email (Q1): addresses registered or
 * invited elsewhere get a neutral "unavailable", so we never reveal which company they belong to.
 * An expired open invitation in the same company is reused (new token, new expiry).
 */
export async function checkEmail(
  executor: Tx | typeof db,
  companyId: number,
  email: string,
  ignoreInvitationId?: number,
): Promise<EmailCheck> {
  if (!isValidEmail(email)) return { status: 'invalid' };

  const [user] = await executor
    .select({ companyId: users.companyId })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`);
  if (user) return { status: user.companyId === companyId ? 'already_member' : 'unavailable' };

  const conditions = [
    sql`lower(${invitations.email}) = ${email}`,
    isNull(invitations.acceptedAt),
    isNull(invitations.revokedAt),
  ];
  if (ignoreInvitationId) conditions.push(ne(invitations.id, ignoreInvitationId));
  const [open] = await executor
    .select()
    .from(invitations)
    .where(and(...conditions));
  if (!open) return { status: 'invitable' };

  const expired = open.expiresAt <= new Date();
  if (open.companyId !== companyId) {
    if (!expired) return { status: 'unavailable' };
    // A dead invitation from another company shouldn't block this one.
    await executor
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(eq(invitations.id, open.id));
    return { status: 'invitable' };
  }
  return expired ? { status: 'invitable', reuse: open } : { status: 'pending' };
}

export function checkMessage(
  status: Exclude<EmailCheck['status'], 'invitable'>,
  email: string,
  companyName: string,
): string {
  switch (status) {
    case 'already_member':
      return `${email} is already a member of ${companyName}`;
    case 'pending':
      return `${email} already has a pending invitation. Resend it from Pending invitations.`;
    case 'unavailable':
      return `${email} can't be invited (it may already be in use)`;
    case 'invalid':
      return `${email} isn't a valid email address`;
  }
}

export async function inviterAndCompany(
  executor: Tx | typeof db,
  companyId: number,
  inviterId: number,
) {
  const [company] = await executor
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, companyId));
  const [inviter] = await executor
    .select({ email: users.email, name: users.name })
    .from(users)
    .where(eq(users.id, inviterId));
  return {
    companyName: company.name,
    inviterName: displayName(inviter),
    inviterEmail: inviter.email,
  };
}

/** Queues the invitation email for this token. Call inside the transaction that issued the token. */
export async function queueInvitationEmail(tx: Tx, invitation: Invitation, token: string) {
  const context = await inviterAndCompany(tx, invitation.companyId, invitation.invitedBy);
  const groupNames = (await invitationGroupsOf(tx, [invitation.id])).get(invitation.id) ?? [];
  await enqueueEmail(tx, {
    companyId: invitation.companyId,
    kind: 'invitation',
    to: invitation.email,
    related: { type: 'invitation', id: invitation.id },
    message: invitationEmail({
      ...context,
      role: invitation.role,
      message: invitation.message,
      acceptUrl: inviteUrl(token),
      expiresAt: invitation.expiresAt,
      groups: groupNames.map((g) => g.name),
    }),
  });
}

export interface IssueParams {
  companyId: number;
  invitedBy: number;
  email: string;
  role: Role;
  message: string | null;
  reuse?: Invitation;
  send: boolean;
  /** Groups they join when they accept (M5). */
  groupIds?: number[];
}

/** Groups attached to invitations: Map<invitationId, {id, name}[]>. */
export async function invitationGroupsOf(executor: Tx | typeof db, invitationIds: number[]) {
  const map = new Map<number, Array<{ id: number; name: string }>>();
  if (invitationIds.length === 0) return map;
  const rows = await executor
    .select({ invitationId: invitationGroups.invitationId, id: groups.id, name: groups.name })
    .from(invitationGroups)
    .innerJoin(groups, eq(groups.id, invitationGroups.groupId))
    .where(inArray(invitationGroups.invitationId, invitationIds))
    .orderBy(asc(groups.name));
  for (const row of rows) {
    const list = map.get(row.invitationId) ?? [];
    list.push({ id: row.id, name: row.name });
    map.set(row.invitationId, list);
  }
  return map;
}

/** Creates (or renews an expired) invitation with a fresh token; optionally queues the email. */
export async function issueInvitation(
  tx: Tx,
  params: IssueParams,
): Promise<{ invitation: Invitation; token: string }> {
  const { token, tokenHash } = generateInvitationToken();
  const now = new Date();
  const values = {
    role: params.role,
    message: params.message,
    tokenHash,
    invitedBy: params.invitedBy,
    expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
    lastSentAt: params.send ? now : null,
  };
  const [invitation] = params.reuse
    ? await tx
        .update(invitations)
        .set({ ...values, createdAt: now })
        .where(eq(invitations.id, params.reuse.id))
        .returning()
    : await tx
        .insert(invitations)
        .values({ ...values, companyId: params.companyId, email: params.email })
        .returning();
  await tx.delete(invitationGroups).where(eq(invitationGroups.invitationId, invitation.id));
  if (params.groupIds?.length) {
    await tx
      .insert(invitationGroups)
      .values(params.groupIds.map((groupId) => ({ invitationId: invitation.id, groupId })));
  }
  if (params.send) await queueInvitationEmail(tx, invitation, token);
  return { invitation, token };
}

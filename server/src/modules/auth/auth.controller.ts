import type { Request, Response } from 'express';
import { eq, and, gt, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { companies, users, passwordResetTokens, guidelineCategories } from '../../db/schema.js';
import { comparePassword, hashPassword } from '../../lib/password.js';
import { hashResetToken } from '../../lib/resetToken.js';
import { recordAuditLog } from '../../lib/auditLog.js';
import { nudgeOutbox } from '../../lib/mail/outbox.js';
import { optionalEmail, optionalString } from '../../lib/validate.js';
import { HttpError, isUniqueViolation } from '../../lib/http.js';
import { DEFAULT_CATEGORY_NAME } from '../company/categories/categories.service.js';
import { endSession, startSession, toSessionUser } from './session.js';
import { sendPasswordReset } from './passwordReset.js';

export const MAX_NAME_LENGTH = 120;

/** Optional display name: trimmed, collapsed whitespace, at most 120 characters. */
export function readName(value: unknown): string | undefined {
  const raw = optionalString(value, 'Name', { maxLength: MAX_NAME_LENGTH * 2 });
  if (raw === undefined) return undefined;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name.length > MAX_NAME_LENGTH)
    throw new HttpError(400, `Name must be at most ${MAX_NAME_LENGTH} characters`);
  return name;
}

export async function register(req: Request, res: Response) {
  const companyName = optionalString(req.body?.companyName, 'Company name', {
    maxLength: 255,
  })?.trim();
  const email = optionalEmail(req.body?.email);
  const password = optionalString(req.body?.password, 'Password', { maxLength: 200 });
  const name = readName(req.body?.name) || null;

  if (!companyName || !email || !password) {
    return res.status(400).json({ error: 'Company name, email and password are required' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const [existingUser] = await db.select().from(users).where(eq(users.email, email));

  if (existingUser) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  const passwordHash = await hashPassword(password);

  // One transaction: a failure creating the user must not leave an orphaned company behind.
  let created;
  try {
    created = await db.transaction(async (tx) => {
      const [company] = await tx.insert(companies).values({ name: companyName }).returning();
      await tx
        .insert(guidelineCategories)
        .values({ companyId: company.id, name: DEFAULT_CATEGORY_NAME, position: 0 });
      // Whoever registers the company is an Admin (D-4); there is no separate Owner role.
      const [user] = await tx
        .insert(users)
        .values({
          companyId: company.id,
          email,
          name,
          passwordHash,
          role: 'admin',
          lastActiveAt: new Date(),
        })
        .returning();
      return { company, user };
    });
  } catch (err) {
    // Lost a race with a concurrent signup for the same email.
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    throw err;
  }
  const { company, user } = created;

  startSession(res, user);

  await recordAuditLog({
    companyId: company.id,
    userId: user.id,
    action: 'company.registered',
    entityType: 'company',
    entityId: company.id,
  });

  res.status(201).json(await toSessionUser(user));
}

export async function login(req: Request, res: Response) {
  const email = optionalEmail(req.body?.email);
  const password = optionalString(req.body?.password, 'Password', { maxLength: 200 });

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const [user] = await db.select().from(users).where(eq(users.email, email));

  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const passwordMatches = await comparePassword(password, user.passwordHash);

  if (!passwordMatches) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  // Only revealed to someone who knows the password.
  if (user.status !== 'active') {
    return res.status(403).json({
      error: 'This account has been deactivated. Ask an admin of your company to reactivate it.',
    });
  }

  startSession(res, user);
  await db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id));

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'user.logged_in',
    entityType: 'user',
    entityId: user.id,
  });

  res.json(await toSessionUser(user));
}

export function logout(_req: Request, res: Response) {
  endSession(res);
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const [user] = await db.select().from(users).where(eq(users.id, req.user!.id));

  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  res.json(await toSessionUser(user));
}

export async function forgotPassword(req: Request, res: Response) {
  const email = optionalEmail(req.body?.email);

  if (!email) {
    return res.status(400).json({ error: 'Email is required' });
  }

  const [user] = await db.select().from(users).where(eq(users.email, email));

  // Always respond the same way so callers can't use this to enumerate accounts.
  const genericResponse = {
    message: 'If an account with that email exists, a reset link has been sent.',
  };

  if (!user || user.status !== 'active') {
    return res.json(genericResponse);
  }

  const token = await sendPasswordReset(user);
  nudgeOutbox();

  // Outside production the token is also returned, so the flow works without an inbox.
  if (process.env.NODE_ENV !== 'production') {
    return res.json({ ...genericResponse, token });
  }

  res.json(genericResponse);
}

export async function resetPassword(req: Request, res: Response) {
  const token = optionalString(req.body?.token, 'Token', { maxLength: 200 });
  const password = optionalString(req.body?.password, 'Password', { maxLength: 200 });

  if (!token || !password) {
    return res.status(400).json({ error: 'Token and password are required' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const tokenHash = hashResetToken(token);

  const [resetToken] = await db
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, tokenHash),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, new Date()),
      ),
    );

  if (!resetToken) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }

  const passwordHash = await hashPassword(password);

  await db.transaction(async (tx) => {
    // Claim the token atomically so two concurrent requests can't both use it.
    const claimed = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.id, resetToken.id), isNull(passwordResetTokens.usedAt)))
      .returning({ id: passwordResetTokens.id });

    if (claimed.length === 0) {
      throw new HttpError(400, 'Invalid or expired reset token');
    }

    // A new password signs out every existing session (e.g. one an attacker may hold).
    await tx
      .update(users)
      .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, resetToken.userId));
  });

  res.status(204).end();
}

/**
 * PATCH /me { name?, email?, newPassword?, currentPassword? }
 * Changing the name needs no password; changing email or password does.
 */
export async function updateMe(req: Request, res: Response) {
  const name = readName(req.body?.name);
  const email = optionalEmail(req.body?.email);
  const currentPassword = optionalString(req.body?.currentPassword, 'Current password', {
    maxLength: 200,
  });
  const newPassword =
    optionalString(req.body?.newPassword, 'New password', { maxLength: 200 }) || undefined;

  if (name === undefined && !email && !newPassword) {
    return res.status(400).json({ error: 'Provide a new name, email or password' });
  }

  if (newPassword && newPassword.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const [user] = await db.select().from(users).where(eq(users.id, req.user!.id));

  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const changesCredentials = Boolean(newPassword) || (email !== undefined && email !== user.email);
  if (changesCredentials) {
    if (!currentPassword) {
      return res.status(400).json({ error: 'Current password is required' });
    }
    if (!(await comparePassword(currentPassword, user.passwordHash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
  }

  if (email && email !== user.email) {
    const [existing] = await db.select().from(users).where(eq(users.email, email));

    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
  }

  const updates: {
    name?: string | null;
    email?: string;
    passwordHash?: string;
    sessionVersion?: SQL;
  } = {};
  if (name !== undefined) updates.name = name || null;
  if (email) updates.email = email;
  if (newPassword) {
    updates.passwordHash = await hashPassword(newPassword);
    // Sign out other devices; this one gets a fresh cookie below.
    updates.sessionVersion = sql`${users.sessionVersion} + 1`;
  }

  let updated;
  try {
    [updated] = await db.update(users).set(updates).where(eq(users.id, user.id)).returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    throw err;
  }

  if (newPassword) startSession(res, updated);

  await recordAuditLog({
    companyId: updated.companyId,
    userId: updated.id,
    action: 'user.profile_updated',
    entityType: 'user',
    entityId: updated.id,
  });

  res.json(await toSessionUser(updated));
}

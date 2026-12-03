import type { Response } from 'express';
import type { users } from '../../db/schema.js';
import { permissionsFor } from '../../auth/permissions.js';
import { featuresFor } from '../../lib/features.js';
import { AUTH_COOKIE_NAME, signToken } from '../../lib/jwt.js';

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type UserRow = typeof users.$inferSelect;

/** The signed-in user as the client sees it, including what they're allowed to do and which features are on. */
export async function toSessionUser(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    companyId: user.companyId,
    permissions: permissionsFor(user.role),
    features: await featuresFor(user.companyId),
  };
}

/** Issues the session cookie for the user's current session version. */
export function startSession(res: Response, user: Pick<UserRow, 'id' | 'sessionVersion'>) {
  res.cookie(AUTH_COOKIE_NAME, signToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: COOKIE_MAX_AGE_MS,
  });
}

export function endSession(res: Response) {
  res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
}

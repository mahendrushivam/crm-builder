import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import type { Role } from '../auth/permissions.js';

export const AUTH_COOKIE_NAME = 'token';

/**
 * What the session cookie carries: who you are, and which "session version" you signed in under.
 * Bumping users.session_version (deactivation, password change) invalidates every older token.
 * Tokens issued before M4 have no `sv` and count as version 0.
 */
export interface AuthTokenPayload {
  id: number;
  sv?: number;
}

/** The signed-in user, re-read from the database on every request (see requireAuth). */
export interface SessionUser {
  id: number;
  companyId: number;
  role: Role;
}

export function signToken(user: { id: number; sessionVersion: number }): string {
  const payload: AuthTokenPayload = { id: user.id, sv: user.sessionVersion };
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '7d' });
}

export function verifyToken(token: string): AuthTokenPayload {
  return jwt.verify(token, env.jwtSecret) as AuthTokenPayload;
}

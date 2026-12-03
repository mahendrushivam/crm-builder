import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { asyncHandler } from '../lib/http.js';
import { AUTH_COOKIE_NAME, verifyToken, type AuthTokenPayload } from '../lib/jwt.js';

/** "Last active" is written at most this often per user, so reads don't turn into writes. */
export const LAST_ACTIVE_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Authenticates the request from the session cookie.
 *
 * The JWT only proves *who* the caller was when they logged in. Identity, company, role and
 * status are re-read from the database on every request (one primary-key lookup), so:
 *  - a removed or deactivated user loses access on their next request (defect D3, M4),
 *  - bumping `session_version` signs someone out everywhere (deactivation, password change), and
 *  - role changes take effect on the next request instead of the next login.
 */
export const requireAuth = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const token = req.cookies?.[AUTH_COOKIE_NAME];

  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  let payload: AuthTokenPayload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  if (!Number.isInteger(payload?.id)) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  const [user] = await db
    .select({
      id: users.id,
      companyId: users.companyId,
      role: users.role,
      status: users.status,
      sessionVersion: users.sessionVersion,
      lastActiveAt: users.lastActiveAt,
    })
    .from(users)
    .where(eq(users.id, payload.id));

  if (!user || user.status !== 'active' || (payload.sv ?? 0) !== user.sessionVersion) {
    res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
    return res.status(401).json({ error: 'Your session is no longer valid. Please log in again.' });
  }

  const now = Date.now();
  if (!user.lastActiveAt || now - user.lastActiveAt.getTime() > LAST_ACTIVE_THROTTLE_MS) {
    await db
      .update(users)
      .set({ lastActiveAt: new Date(now) })
      .where(eq(users.id, user.id));
  }

  req.user = { id: user.id, companyId: user.companyId, role: user.role };
  next();
});

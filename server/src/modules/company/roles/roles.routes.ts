import { Router, type Request, type Response } from 'express';
import { and, count, eq } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { users } from '../../../db/schema.js';
import { ROLES, permissionsFor, requirePermission } from '../../../auth/permissions.js';
import { requireAuth } from '../../../middleware/auth.js';
import { asyncHandler } from '../../../lib/http.js';

/**
 * GET /api/roles: each role's permissions (from auth/permissions.ts, the single source of truth) and
 * how many active people have it. Feeds the role matrix on Roles & access (mock 09).
 */
async function list(req: Request, res: Response) {
  const rows = await db
    .select({ role: users.role, total: count() })
    .from(users)
    .where(and(eq(users.companyId, req.user!.companyId), eq(users.status, 'active')))
    .groupBy(users.role);
  res.json(
    ROLES.map((role) => ({
      role,
      permissions: permissionsFor(role),
      activeMembers: rows.find((r) => r.role === role)?.total ?? 0,
    })),
  );
}

export const rolesRouter = Router();
rolesRouter.get('/', requireAuth, requirePermission('team.view'), asyncHandler(list));

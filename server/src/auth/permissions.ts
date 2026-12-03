import type { NextFunction, Request, Response } from 'express';

/**
 * The single place that decides who may do what (docs/roadmap/README.md §3.2).
 *
 * Roles say *what* someone can do. *Which* guidelines they can see and edit is decided by their
 * groups and the category's access and editor groups: see `auth/scope.ts` (M5).
 */

export const ROLES = ['admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'guidelines.view',
  'guidelines.acknowledge',
  'guidelines.create',
  /** Edit guidelines in categories whose editor groups you belong to (see auth/scope.ts). */
  'guidelines.edit',
  /** Edit any guideline in the company, in any category. */
  'guidelines.editAny',
  'guidelines.archive',
  'guidelines.delete',
  'guidelines.viewArchived',
  'guidelines.viewReports',
  'categories.manage',
  'team.view',
  'team.manage',
  'company.manage',
  'activity.view',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  // Editors add, amend and publish guidelines (no approval step, Q2) in the categories whose editor
  // groups they belong to (D-10), and see reports and the team. Archive/delete stay Admin-only (D-6).
  editor: [
    'guidelines.view',
    'guidelines.acknowledge',
    'guidelines.create',
    'guidelines.edit',
    'guidelines.viewReports',
    'team.view',
  ],
  // Viewers read and acknowledge (D-5).
  viewer: ['guidelines.view', 'guidelines.acknowledge'],
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export interface PermissionSubject {
  id: number;
  companyId: number;
  role: Role;
}

export function can(user: Pick<PermissionSubject, 'role'>, permission: Permission): boolean {
  return ROLE_PERMISSIONS[user.role]?.includes(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

/** Express guard: 403 unless the signed-in user has the permission. Use after requireAuth. */
export function requirePermission(permission: Permission) {
  return function permissionGuard(req: Request, res: Response, next: NextFunction) {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    if (!can(req.user, permission)) return res.status(403).json({ error: 'Forbidden' });
    next();
  };
}

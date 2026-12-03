import type { Permission } from '../types';

export interface NavItem {
  key: string;
  label: string;
  path: string;
  /** Shown only to users with this permission. */
  permission?: Permission;
}

export const PATHS = {
  home: '/',
  guidelines: '/company/guidelines',
  guideline: (id: number | string) => `/company/guidelines/${id}`,
  compare: (id: number | string, from: number, to: number) =>
    `/company/guidelines/${id}/compare?from=${from}&to=${to}`,
  team: '/company/team',
  access: '/company/access',
  activity: '/company/activity',
  settings: '/company/settings',
  profile: '/profile',
} as const;

export const COMPANY_NAV: NavItem[] = [
  { key: 'guidelines', label: 'Guidelines', path: PATHS.guidelines },
  { key: 'team', label: 'Team', path: PATHS.team, permission: 'team.view' },
  { key: 'access', label: 'Roles & access', path: PATHS.access, permission: 'categories.manage' },
  { key: 'activity', label: 'Activity', path: PATHS.activity, permission: 'activity.view' },
  { key: 'settings', label: 'Settings', path: PATHS.settings, permission: 'company.manage' },
];

/** Which nav item is active for a pathname ('/company/guidelines/12' → 'guidelines'). */
export function activeNavKey(pathname: string): string {
  if (pathname === '/') return 'home';
  if (pathname.startsWith(PATHS.profile)) return 'profile';
  const match = COMPANY_NAV.find(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
  );
  return match?.key ?? '';
}

export interface Crumb {
  label: string;
  path?: string;
}

/**
 * Breadcrumbs for the header: "Acme Inc › Guidelines › Data Protection Policy".
 * `pageTitle` is the dynamic last crumb set by detail pages (see usePageTitle).
 */
export function buildBreadcrumbs(
  pathname: string,
  companyName: string | undefined,
  pageTitle: string | null,
): Crumb[] {
  const company: Crumb = { label: companyName ?? 'Company', path: PATHS.home };

  if (pathname === '/') return [company, { label: 'Home' }];
  if (pathname.startsWith(PATHS.profile)) return [company, { label: 'My profile' }];

  const item = COMPANY_NAV.find(
    (nav) => pathname === nav.path || pathname.startsWith(`${nav.path}/`),
  );
  if (!item) return [company, { label: pageTitle ?? 'Not found' }];

  if (pathname === item.path) return [company, { label: item.label }];
  return [company, { label: item.label, path: item.path }, { label: pageTitle ?? '…' }];
}

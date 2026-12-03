import type {
  Group,
  Invitation,
  TeamList,
  TeamMember,
  AuditLogEntry,
  AuthUser,
  Category,
  Guideline,
  GuidelineCapabilities,
  GuidelineDetail,
  GuidelineList,
  GuidelineSummary,
  GuidelineVersion,
  Permission,
} from '../types';

export const ADMIN_PERMISSIONS: Permission[] = [
  'guidelines.view',
  'guidelines.acknowledge',
  'guidelines.create',
  'guidelines.edit',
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
];
export const EDITOR_PERMISSIONS: Permission[] = [
  'guidelines.view',
  'guidelines.acknowledge',
  'guidelines.create',
  'guidelines.edit',
  'guidelines.viewReports',
  'team.view',
];
export const VIEWER_PERMISSIONS: Permission[] = ['guidelines.view', 'guidelines.acknowledge'];

export const NO_CAPABILITIES: GuidelineCapabilities = {
  edit: false,
  archive: false,
  delete: false,
  viewReports: false,
};
export const ALL_CAPABILITIES: GuidelineCapabilities = {
  edit: true,
  archive: true,
  delete: true,
  viewReports: true,
};

export const ADMIN: AuthUser = {
  id: 1,
  email: 'admin@acme.test',
  name: null,
  role: 'admin',
  companyId: 1,
  permissions: ADMIN_PERMISSIONS,
};
export const EDITOR: AuthUser = {
  id: 2,
  email: 'editor@acme.test',
  name: null,
  role: 'editor',
  companyId: 1,
  permissions: EDITOR_PERMISSIONS,
};
export const VIEWER: AuthUser = {
  id: 3,
  email: 'viewer@acme.test',
  name: null,
  role: 'viewer',
  companyId: 1,
  permissions: VIEWER_PERMISSIONS,
};

export function makeGuideline(overrides: Partial<Guideline> = {}): Guideline {
  return {
    id: 1,
    title: 'Handbook',
    description: 'Employee handbook',
    mimeType: 'text/plain',
    fileSize: 1024,
    version: 1,
    status: 'published',
    reviewDate: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    categoryId: 1,
    categoryName: 'General',
    ownerId: 1,
    ownerEmail: 'admin@acme.test',
    uploadedBy: 1,
    uploadedByEmail: 'admin@acme.test',
    acknowledgedAt: null,
    acknowledgedCount: null,
    audienceCount: null,
    currentVersionId: 11,
    ackRequiredFromVersion: 1,
    ackDueAt: null,
    changeSummary: 'Initial version',
    changeType: 'initial',
    publishedAt: '2026-01-01T00:00:00.000Z',
    publishedByEmail: 'admin@acme.test',
    lastAcknowledgment: null,
    hasDraft: false,
    permissions: NO_CAPABILITIES,
    ...overrides,
  };
}

export function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 1,
    name: 'General',
    position: 0,
    visibility: 'everyone',
    guidelineCount: 1,
    archivedCount: null,
    canEdit: true,
    accessGroups: null,
    editorGroups: null,
    ...overrides,
  };
}

export function makeGuidelineDetail(overrides: Partial<GuidelineDetail> = {}): GuidelineDetail {
  return { ...makeGuideline(overrides), memberCount: null, ...overrides };
}

export function makeList(
  items: Guideline[],
  overrides: Partial<GuidelineList> = {},
): GuidelineList {
  return { items, total: items.length, page: 1, pageSize: 20, memberCount: null, ...overrides };
}

export function makeAuditEntry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: 1,
    action: 'guideline.uploaded',
    entityType: 'guideline',
    entityId: 1,
    metadata: { title: 'Handbook' },
    createdAt: '2026-01-01T00:00:00.000Z',
    userId: 1,
    userEmail: 'admin@acme.test',
    entityTitle: 'Handbook',
    ...overrides,
  };
}

export function authValue(user: AuthUser | null) {
  return {
    user,
    loading: false,
    login: async () => {},
    register: async () => {},
    acceptInvitation: async () => {},
    updateUser: () => {},
    logout: async () => {},
  };
}

export function makeVersion(overrides: Partial<GuidelineVersion> = {}): GuidelineVersion {
  return {
    id: 11,
    versionNumber: 1,
    status: 'published',
    title: 'Handbook',
    description: null,
    mimeType: 'text/plain',
    fileSize: 1024,
    originalFilename: 'handbook.txt',
    changeSummary: 'Initial version',
    changeType: 'initial',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    publishedAt: '2026-01-01T00:00:00.000Z',
    createdByEmail: 'admin@acme.test',
    publishedByEmail: 'admin@acme.test',
    uploadedByEmail: 'admin@acme.test',
    restoredFromVersionNumber: null,
    hasText: true,
    acknowledgedCount: null,
    ...overrides,
  };
}

export function makeSummary(overrides: Partial<GuidelineSummary> = {}): GuidelineSummary {
  return { total: 3, acknowledged: 1, pending: 2, reviewOverdue: 1, drafts: null, ...overrides };
}

export function makeMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    id: 3,
    email: 'priya.shah@acme.test',
    name: 'Priya Shah',
    role: 'viewer',
    status: 'active',
    lastActiveAt: '2026-01-02T00:00:00.000Z',
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    acknowledgedCount: 1,
    visibleGuidelines: 2,
    groups: [],
    registeredCompany: false,
    ...overrides,
  };
}

export function makeTeam(items: TeamMember[], overrides: Partial<TeamList> = {}): TeamList {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 20,
    publishedGuidelines: 2,
    stats: {
      active: items.filter((m) => m.status === 'active').length,
      deactivated: items.filter((m) => m.status === 'deactivated').length,
      pendingInvitations: 0,
      groups: 0,
    },
    roleMigration: null,
    ...overrides,
  };
}

export function makeInvitation(overrides: Partial<Invitation> = {}): Invitation {
  return {
    id: 7,
    email: 'nina@acme.test',
    role: 'viewer',
    message: null,
    state: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastSentAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2099-01-08T00:00:00.000Z',
    revokedAt: null,
    invitedBy: { id: 1, email: 'admin@acme.test', name: 'Alex Morgan' },
    groups: [],
    delivery: {
      status: 'delivered',
      attempts: 1,
      maxAttempts: 5,
      lastError: null,
      nextAttemptAt: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    resendsLeft: 3,
    ...overrides,
  };
}

export function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 5,
    name: 'Leadership',
    createdAt: '2026-01-01T00:00:00.000Z',
    members: [],
    canSee: [],
    canEdit: [],
    ...overrides,
  };
}

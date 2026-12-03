export type Permission =
  | 'guidelines.view'
  | 'guidelines.acknowledge'
  | 'guidelines.create'
  | 'guidelines.edit'
  | 'guidelines.editAny'
  | 'guidelines.archive'
  | 'guidelines.delete'
  | 'guidelines.viewArchived'
  | 'guidelines.viewReports'
  | 'categories.manage'
  | 'team.view'
  | 'team.manage'
  | 'company.manage'
  | 'activity.view';

/** Admin: everything. Editor: add, amend and publish guidelines. Viewer: read and acknowledge. */
export type Role = 'admin' | 'editor' | 'viewer';
export type UserStatus = 'active' | 'deactivated';

export interface AuthUser {
  id: number;
  email: string;
  /** Display name; null until they set one (fall back to the email). */
  name: string | null;
  role: Role;
  companyId: number;
  /** What this user may do, decided by the server. */
  permissions: Permission[];
  /** Rollout switches for their company (M6). Missing = on. */
  features?: Partial<Record<Feature, boolean>>;
}

/** scoped_access: restricted categories are enforced for the company. */
export type Feature = 'scoped_access';

export type CategoryVisibility = 'everyone' | 'restricted';

export interface GroupRef {
  id: number;
  name: string;
}

export interface Category {
  id: number;
  name: string;
  position: number;
  /** everyone: the whole company. restricted: only its access and editor groups (Admins see all). */
  visibility: CategoryVisibility;
  /** Published guidelines in the category. */
  guidelineCount: number;
  /** Archived guidelines; null when the user can't see archived guidelines. */
  archivedCount: number | null;
  /** Whether the signed-in user can add and edit guidelines here. */
  canEdit: boolean;
  /** Who can see a restricted category (null unless you manage categories). */
  accessGroups: GroupRef[] | null;
  /** Whose Editors can edit it (null unless you manage categories). */
  editorGroups: GroupRef[] | null;
}

export interface GroupMember {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  status: UserStatus;
}

export interface Group {
  id: number;
  name: string;
  createdAt: string;
  members: GroupMember[];
  /** Restricted categories this group can see. */
  canSee: GroupRef[];
  /** Categories this group's Editors can edit. */
  canEdit: GroupRef[];
}

/** everyone: open category. group: restricted, visible via a group. admin: restricted, Admins see all. */
export type CategoryAccessLevel = 'everyone' | 'group' | 'admin' | 'hidden';

export interface AccessPreview {
  role: Role;
  /** False while category restrictions are switched off for the company. */
  enforced?: boolean;
  visibleGuidelines: number;
  totalGuidelines: number;
  categories: Array<{
    id: number;
    name: string;
    visibility: CategoryVisibility;
    published: number;
    access: CategoryAccessLevel;
    via: string[];
    canEdit: boolean;
  }>;
  person?: { id: number; email: string; name: string | null };
}

export interface GuidelineAccess {
  category: { id: number; name: string; visibility: CategoryVisibility };
  /** False while category restrictions are switched off for the company. */
  enforced?: boolean;
  accessGroups: GroupRef[];
  editorGroups: GroupRef[];
  audience: Array<{
    id: number;
    name: string | null;
    email: string;
    role: Role;
    reason: 'admin' | 'everyone' | 'group';
    via: string[];
    canEdit: boolean;
  }>;
}

export interface RoleInfo {
  role: Role;
  permissions: Permission[];
  activeMembers: number;
}

/** What the signed-in user may do with one guideline (computed by the server). */
export interface GuidelineCapabilities {
  edit: boolean;
  archive: boolean;
  delete: boolean;
  viewReports: boolean;
}

/** draft = never published yet (only visible to people who can edit it). */
export type GuidelineStatus = 'draft' | 'published' | 'archived';
export type ChangeType = 'initial' | 'minor' | 'material';
export type VersionStatus = 'draft' | 'published' | 'superseded';

export interface Guideline {
  id: number;
  title: string;
  description: string | null;
  mimeType: string;
  fileSize: number;
  version: number;
  status: GuidelineStatus;
  reviewDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  /** Latest change to the file or details. */
  updatedAt: string;
  categoryId: number;
  categoryName: string;
  /** Person accountable for the guideline. */
  ownerId: number;
  ownerEmail: string;
  uploadedBy: number;
  uploadedByEmail: string;
  /** The current published version (null for a never-published draft). */
  currentVersionId: number | null;
  /** People are up to date if they acknowledged this version number or later. */
  ackRequiredFromVersion: number;
  /** Deadline for acknowledging the latest material change. */
  ackDueAt: string | null;
  /** What changed in the current version. */
  changeSummary: string | null;
  changeType: ChangeType | null;
  publishedAt: string | null;
  publishedByEmail: string | null;
  /** When *I* became up to date with the latest material change; null = needs my acknowledgment. */
  acknowledgedAt: string | null;
  /** The latest version I acknowledged (possibly older than the current one). */
  lastAcknowledgment: { versionNumber: number; acknowledgedAt: string } | null;
  /** Report viewers only: how many people are up to date. */
  acknowledgedCount: number | null;
  /** Report viewers only: how many active people can see it (the denominator). */
  audienceCount: number | null;
  /** Editors only: a new version is being drafted. */
  hasDraft: boolean;
  permissions: GuidelineCapabilities;
}

export interface GuidelineDetail extends Guideline {
  /** Admins only: number of users in the company (denominator for acknowledgedCount). */
  memberCount: number | null;
}

export interface GuidelineList extends Paginated<Guideline> {
  /** Admins only: number of users in the company. */
  memberCount: number | null;
}

export interface GuidelineSummary {
  total: number;
  acknowledged: number;
  pending: number;
  reviewOverdue: number;
  /** Drafts the user can work on (null if they can't edit guidelines). */
  drafts: number | null;
}

export interface GuidelineVersion {
  id: number;
  /** Null while a draft. */
  versionNumber: number | null;
  status: VersionStatus;
  title: string;
  description: string | null;
  mimeType: string;
  fileSize: number;
  originalFilename: string | null;
  changeSummary: string | null;
  changeType: ChangeType | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  createdByEmail: string;
  publishedByEmail: string | null;
  uploadedByEmail: string;
  restoredFromVersionNumber: number | null;
  /** A text version exists, so it can be diffed. */
  hasText: boolean;
  /** Report viewers only. */
  acknowledgedCount: number | null;
}

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
  segments?: DiffSegment[];
}

export type DiffBlock = { kind: 'lines'; lines: DiffLine[] } | { kind: 'skipped'; count: number };

export interface VersionComparison {
  from: {
    id: number;
    versionNumber: number | null;
    status: VersionStatus;
    title: string;
    publishedAt: string | null;
    changeSummary: string | null;
  };
  to: {
    id: number;
    versionNumber: number | null;
    status: VersionStatus;
    title: string;
    publishedAt: string | null;
    changeSummary: string | null;
  };
  fields: Array<{ field: string; label: string; from: unknown; to: unknown; changed: boolean }>;
  text:
    | {
        status: 'available';
        truncated: boolean;
        diff: { added: number; removed: number; blocks: DiffBlock[] };
      }
    | { status: 'unavailable' | 'too_large' | 'identical' };
}

export interface AcknowledgmentStatus {
  userId: number;
  email: string;
  /** When they became up to date with the latest material change (null = pending). */
  acknowledgedAt: string | null;
  lastAcknowledgedVersion: number | null;
  lastAcknowledgedAt: string | null;
}

export interface Company {
  id: number;
  name: string;
  createdAt: string;
}

export interface TeamMember {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  status: UserStatus;
  lastActiveAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
  /** Published guidelines they're up to date on. */
  acknowledgedCount: number;
  /** Published guidelines they can see (the denominator). */
  visibleGuidelines: number;
  groups: GroupRef[];
  /** The person who created the company workspace (informational only). */
  registeredCompany: boolean;
}

/** One-time notice after the M4 role migration (member → editor/viewer). */
export interface RoleMigrationNotice {
  id: number;
  createdAt: string;
  metadata: { editors: Array<{ id: number; email: string }>; viewerCount: number };
}

export interface TeamList extends Paginated<TeamMember> {
  publishedGuidelines: number;
  stats: { active: number; deactivated: number; pendingInvitations: number | null; groups: number };
  roleMigration: RoleMigrationNotice | null;
}

export type EmailDeliveryStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'deferred'
  | 'delivered'
  | 'bounced'
  | 'blocked'
  | 'complained'
  | 'failed';

export interface EmailDelivery {
  status: EmailDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  /** When the next retry happens (queued only). */
  nextAttemptAt: string | null;
  updatedAt: string;
}

export type InvitationState = 'pending' | 'expired' | 'accepted' | 'revoked' | 'declined';
export type InvitationFilter = 'open' | 'attention' | 'expired' | 'revoked';

export interface Invitation {
  id: number;
  email: string;
  role: Role;
  message: string | null;
  state: InvitationState;
  createdAt: string;
  lastSentAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  invitedBy: { id: number; email: string; name: string };
  /** Groups they join when they accept. */
  groups: GroupRef[];
  delivery: EmailDelivery | null;
  resendsLeft: number;
}

export interface InvitationList {
  items: Invitation[];
  counts: Record<InvitationFilter, number>;
}

export type InviteResultStatus =
  'invited' | 'will_invite' | 'already_member' | 'pending' | 'unavailable' | 'invalid';

export interface InviteResult {
  email: string;
  status: InviteResultStatus;
  message?: string;
  invitationId?: number;
}

export interface InviteResponse {
  results: InviteResult[];
  invited: number;
  inviteUrl?: string;
}

export type InvitationLookup =
  | {
      status: 'pending';
      companyName: string;
      email: string;
      role: Role;
      groups: string[];
      message: string | null;
      expiresAt: string;
      invitedBy: { name: string; email: string };
    }
  | { status: 'expired' | 'accepted' | 'revoked' | 'declined'; companyName: string };

export interface AuditLogEntry {
  id: number;
  action: string;
  entityType: string | null;
  entityId: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  userId: number | null;
  userEmail: string | null;
  /** Current title of the referenced guideline; null if it was deleted. */
  entityTitle: string | null;
}

export type ActivityType = 'guidelines' | 'team' | 'company' | 'signins' | 'profile';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

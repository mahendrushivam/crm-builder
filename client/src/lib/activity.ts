import type { AuditLogEntry } from '../types';
import { PATHS } from '../layout/navigation';
import { ROLE_LABELS } from './format';

export interface ActivityDescription {
  /** Who did it ("Sam Lee", or "System" for automated changes). */
  actor: string;
  /** What they did, e.g. "uploaded version 3 of". */
  verb: string;
  /** What it was done to; linked when the guideline still exists. */
  target?: { label: string; href?: string };
}

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;
const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

function guidelineTarget(entry: AuditLogEntry) {
  const label =
    entry.entityTitle ?? str(entry.metadata?.title) ?? `guideline #${entry.entityId ?? '?'}`;
  // Link only while the guideline still exists (entityTitle is null once it's deleted).
  const href = entry.entityTitle && entry.entityId ? PATHS.guideline(entry.entityId) : undefined;
  return { label, href };
}

function roleLabel(role: string): string {
  return role in ROLE_LABELS ? ROLE_LABELS[role as keyof typeof ROLE_LABELS] : role;
}

function humanizeAction(action: string): string {
  return action.replace(/[._]/g, ' ');
}

/** Turns a raw audit entry ("guideline.version_uploaded", guideline #4) into a sentence. */
export function describeActivity(entry: AuditLogEntry): ActivityDescription {
  const actor = entry.userEmail ?? 'System';
  const meta = entry.metadata ?? {};

  switch (entry.action) {
    case 'guideline.uploaded':
      return { actor, verb: 'uploaded', target: guidelineTarget(entry) };
    case 'guideline.updated':
      return { actor, verb: 'edited the details of', target: guidelineTarget(entry) };
    case 'guideline.version_uploaded': {
      const version = num(meta.version);
      return {
        actor,
        verb: version ? `uploaded version ${version} of` : 'uploaded a new version of',
        target: guidelineTarget(entry),
      };
    }
    case 'guideline.deleted':
      return {
        actor,
        verb: 'deleted',
        target: { label: str(meta.title) ?? `guideline #${entry.entityId ?? '?'}` },
      };
    case 'guideline.acknowledged':
      return { actor, verb: 'acknowledged', target: guidelineTarget(entry) };
    case 'guideline.published': {
      const version = num(meta.version);
      const kind = str(meta.changeType);
      const label =
        kind === 'minor' ? ' (minor change)' : kind === 'material' ? ' (material change)' : '';
      return {
        actor,
        verb: version ? `published version ${version}${label} of` : 'published',
        target: guidelineTarget(entry),
      };
    }
    case 'guideline.draft_created':
      return { actor, verb: 'started a new draft guideline', target: guidelineTarget(entry) };
    case 'guideline.draft_started':
      return { actor, verb: 'started a new version of', target: guidelineTarget(entry) };
    case 'guideline.draft_updated':
      return { actor, verb: 'updated the draft of', target: guidelineTarget(entry) };
    case 'guideline.draft_discarded':
      return { actor, verb: 'discarded the draft of', target: guidelineTarget(entry) };
    case 'guideline.draft_deleted':
      return {
        actor,
        verb: 'discarded the unpublished guideline',
        target: { label: str(meta.title) ?? `guideline #${entry.entityId ?? '?'}` },
      };
    case 'guideline.version_restored':
      return {
        actor,
        verb: `restored version ${num(meta.fromVersion) ?? '?'} as a draft of`,
        target: guidelineTarget(entry),
      };
    case 'guideline.archived':
      return { actor, verb: 'archived', target: guidelineTarget(entry) };
    case 'guideline.unarchived':
      return { actor, verb: 'restored from the archive', target: guidelineTarget(entry) };
    case 'category.created':
      return { actor, verb: `added the category “${str(meta.name) ?? '?'}”` };
    case 'category.renamed':
      return {
        actor,
        verb: `renamed the category “${str(meta.from) ?? '?'}” to “${str(meta.to) ?? '?'}”`,
      };
    case 'category.deleted':
      return { actor, verb: `deleted the category “${str(meta.name) ?? '?'}”` };
    case 'category.reordered':
      return { actor, verb: 'reordered the guideline categories' };
    case 'category.access_changed': {
      const name = str(meta.name) ?? '?';
      if (meta.visibility === 'restricted') {
        const groups = Array.isArray(meta.accessGroups) ? (meta.accessGroups as string[]) : null;
        return {
          actor,
          verb: groups
            ? `restricted “${name}” to ${groups.length ? groups.join(', ') : 'Admins only'}`
            : `changed who can access “${name}”`,
        };
      }
      return { actor, verb: `changed who can access “${name}”` };
    }
    case 'group.created':
      return { actor, verb: `created the group “${str(meta.name) ?? '?'}”` };
    case 'group.renamed':
      return {
        actor,
        verb: `renamed the group “${str(meta.from) ?? '?'}” to “${str(meta.to) ?? '?'}”`,
      };
    case 'group.members_changed':
      return { actor, verb: `changed the members of “${str(meta.name) ?? '?'}”` };
    case 'group.deleted':
      return { actor, verb: `deleted the group “${str(meta.name) ?? '?'}”` };
    case 'user.groups_changed': {
      const groups = Array.isArray(meta.groups) ? (meta.groups as string[]) : [];
      return {
        actor,
        verb: `set ${str(meta.email) ?? 'a user'}'s groups to ${groups.length ? groups.join(', ') : 'none'}`,
      };
    }
    case 'team.editor_groups_created': {
      const created = Array.isArray(meta.groups) ? meta.groups.length : 0;
      return {
        actor,
        verb: `created ${created} editor group${created === 1 ? '' : 's'} so Editors keep editing their categories`,
      };
    }
    case 'guideline.versions_repaired':
      return { actor, verb: 'repaired the version history of', target: guidelineTarget(entry) };
    case 'user.logged_in':
      return { actor, verb: 'signed in' };
    case 'user.created': {
      const email = str(meta.email);
      const role = str(meta.role);
      return { actor, verb: `added ${email ?? 'a user'} to the team${role ? ` as ${role}` : ''}` };
    }
    case 'user.deleted':
      return { actor, verb: `removed ${str(meta.email) ?? 'a user'} from the team` };
    case 'user.role_changed': {
      const to = str(meta.to);
      return {
        actor,
        verb: `changed ${str(meta.email) ?? 'a user'}'s role to ${to ? roleLabel(to) : 'a new role'}`,
      };
    }
    case 'user.deactivated':
      return { actor, verb: `deactivated ${str(meta.email) ?? 'a user'}` };
    case 'user.reactivated':
      return { actor, verb: `reactivated ${str(meta.email) ?? 'a user'}` };
    case 'user.password_reset_sent':
      return { actor, verb: `sent a password reset email to ${str(meta.email) ?? 'a user'}` };
    case 'invitation.sent': {
      const role = str(meta.role);
      const how = meta.delivery === 'link' ? ' (shared a link)' : '';
      return {
        actor,
        verb: `invited ${str(meta.email) ?? 'someone'}${role ? ` as ${roleLabel(role)}` : ''}${how}`,
      };
    }
    case 'invitation.resent':
      return {
        actor,
        verb: str(meta.previousEmail)
          ? `corrected an invitation from ${str(meta.previousEmail)} to ${str(meta.email) ?? '?'} and resent it`
          : `resent the invitation to ${str(meta.email) ?? 'someone'}`,
      };
    case 'invitation.link_created':
      return { actor, verb: `created a new invite link for ${str(meta.email) ?? 'someone'}` };
    case 'invitation.revoked':
      return { actor, verb: `revoked the invitation for ${str(meta.email) ?? 'someone'}` };
    case 'invitation.accepted':
      return {
        actor,
        verb: `joined the team${str(meta.role) ? ` as ${roleLabel(str(meta.role)!)}` : ''}`,
      };
    case 'invitation.declined':
      return { actor: str(meta.email) ?? 'Someone', verb: 'declined an invitation' };
    case 'team.roles_migrated': {
      const editors = Array.isArray(meta.editors) ? meta.editors.length : 0;
      const viewers = num(meta.viewerCount) ?? 0;
      return {
        actor,
        verb: `introduced Admin/Editor/Viewer roles: ${editors} member${editors === 1 ? '' : 's'} became Editor${editors === 1 ? '' : 's'}, ${viewers} became Viewer${viewers === 1 ? '' : 's'}`,
      };
    }
    case 'user.profile_updated':
      return { actor, verb: 'updated their profile' };
    case 'company.registered':
      return { actor, verb: 'created the company workspace' };
    case 'company.updated': {
      const name = str(meta.name);
      return {
        actor,
        verb: name ? `renamed the company to “${name}”` : 'updated company settings',
      };
    }
    default:
      return { actor, verb: humanizeAction(entry.action) };
  }
}

export function activityTypeLabel(action: string): string {
  if (action.startsWith('guideline.')) return 'Guidelines';
  if (action === 'user.logged_in') return 'Sign-in';
  if (action === 'user.profile_updated') return 'Profile';
  if (['user.', 'invitation.', 'team.', 'group.'].some((prefix) => action.startsWith(prefix)))
    return 'Team';
  if (action.startsWith('company.') || action.startsWith('category.')) return 'Company';
  return 'Other';
}

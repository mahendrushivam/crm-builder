import { describe, expect, it } from 'vitest';
import { activityTypeLabel, describeActivity } from '../activity';
import type { AuditLogEntry } from '../../types';

function entry(overrides: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: 1,
    action: 'guideline.uploaded',
    entityType: 'guideline',
    entityId: 4,
    metadata: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    userId: 1,
    userEmail: 'sam@acme.com',
    entityTitle: 'Data Protection Policy',
    ...overrides,
  };
}

describe('describeActivity', () => {
  it('links to guidelines that still exist', () => {
    expect(
      describeActivity(entry({ action: 'guideline.version_uploaded', metadata: { version: 3 } })),
    ).toEqual({
      actor: 'sam@acme.com',
      verb: 'uploaded version 3 of',
      target: { label: 'Data Protection Policy', href: '/company/guidelines/4' },
    });
  });

  it('uses the recorded title and no link for deleted guidelines', () => {
    const result = describeActivity(
      entry({ action: 'guideline.deleted', entityTitle: null, metadata: { title: 'Old Policy' } }),
    );
    expect(result.verb).toBe('deleted');
    expect(result.target).toEqual({ label: 'Old Policy' });
  });

  it('describes team and company events', () => {
    expect(
      describeActivity(
        entry({ action: 'user.created', metadata: { email: 'bob@acme.com', role: 'member' } }),
      ).verb,
    ).toBe('added bob@acme.com to the team as member');
    expect(
      describeActivity(entry({ action: 'company.updated', metadata: { name: 'Acme Ltd' } })).verb,
    ).toBe('renamed the company to “Acme Ltd”');
    expect(describeActivity(entry({ action: 'user.logged_in' }))).toEqual({
      actor: 'sam@acme.com',
      verb: 'signed in',
    });
  });

  it('describes publishing, drafts, restores and categories', () => {
    expect(
      describeActivity(
        entry({ action: 'guideline.published', metadata: { version: 2, changeType: 'material' } }),
      ).verb,
    ).toBe('published version 2 (material change) of');
    expect(describeActivity(entry({ action: 'guideline.draft_started' })).verb).toBe(
      'started a new version of',
    );
    expect(
      describeActivity(
        entry({ action: 'guideline.version_restored', metadata: { fromVersion: 1 } }),
      ).verb,
    ).toBe('restored version 1 as a draft of');
    const deletedDraft = describeActivity(
      entry({
        action: 'guideline.draft_deleted',
        entityTitle: null,
        metadata: { title: 'Travel' },
      }),
    );
    expect(deletedDraft.target).toEqual({ label: 'Travel' });
    expect(
      describeActivity(
        entry({ action: 'category.renamed', metadata: { from: 'HR', to: 'People' } }),
      ).verb,
    ).toBe('renamed the category “HR” to “People”');
    expect(activityTypeLabel('category.created')).toBe('Company');
  });

  it('describes team management and invitations', () => {
    expect(
      describeActivity(
        entry({ action: 'invitation.sent', metadata: { email: 'nina@acme.test', role: 'editor' } }),
      ).verb,
    ).toBe('invited nina@acme.test as Editor');
    expect(
      describeActivity(
        entry({
          action: 'invitation.resent',
          metadata: { email: 'dana@acme.test', previousEmail: 'dana@acme.con' },
        }),
      ).verb,
    ).toBe('corrected an invitation from dana@acme.con to dana@acme.test and resent it');
    expect(
      describeActivity(entry({ action: 'invitation.accepted', metadata: { role: 'viewer' } })).verb,
    ).toBe('joined the team as Viewer');
    expect(
      describeActivity(
        entry({ action: 'invitation.declined', userEmail: null, metadata: { email: 'x@y.z' } }),
      ),
    ).toEqual({
      actor: 'x@y.z',
      verb: 'declined an invitation',
    });
    expect(
      describeActivity(
        entry({
          action: 'user.role_changed',
          metadata: { email: 'priya@acme.test', from: 'viewer', to: 'editor' },
        }),
      ).verb,
    ).toBe("changed priya@acme.test's role to Editor");
    expect(
      describeActivity(entry({ action: 'user.deactivated', metadata: { email: 'jo@acme.test' } }))
        .verb,
    ).toBe('deactivated jo@acme.test');
    expect(
      describeActivity(
        entry({
          action: 'team.roles_migrated',
          userEmail: null,
          metadata: { editors: [{ id: 1, email: 'a' }], viewerCount: 3 },
        }),
      ),
    ).toEqual({
      actor: 'System',
      verb: 'introduced Admin/Editor/Viewer roles: 1 member became Editor, 3 became Viewers',
    });
    expect(activityTypeLabel('invitation.sent')).toBe('Team');
    expect(activityTypeLabel('team.roles_migrated')).toBe('Team');
  });

  it('describes groups and category access', () => {
    expect(
      describeActivity(
        entry({
          action: 'category.access_changed',
          metadata: { name: 'Leadership', visibility: 'restricted', accessGroups: ['Board'] },
        }),
      ).verb,
    ).toBe('restricted “Leadership” to Board');
    expect(
      describeActivity(
        entry({
          action: 'category.access_changed',
          metadata: { name: 'HR', visibility: 'restricted', accessGroups: [] },
        }),
      ).verb,
    ).toBe('restricted “HR” to Admins only');
    expect(
      describeActivity(entry({ action: 'group.created', metadata: { name: 'Leadership' } })).verb,
    ).toBe('created the group “Leadership”');
    expect(
      describeActivity(
        entry({
          action: 'user.groups_changed',
          metadata: { email: 'p@acme.test', groups: ['HR', 'Leadership'] },
        }),
      ).verb,
    ).toBe("set p@acme.test's groups to HR, Leadership");
    expect(activityTypeLabel('group.deleted')).toBe('Team');
  });

  it('attributes automated changes to "System" and tolerates unknown actions', () => {
    expect(
      describeActivity(entry({ action: 'guideline.versions_repaired', userEmail: null })).actor,
    ).toBe('System');
    expect(describeActivity(entry({ action: 'billing.plan_changed' })).verb).toBe(
      'billing plan changed',
    );
  });
});

describe('activityTypeLabel', () => {
  it('groups actions', () => {
    expect(activityTypeLabel('guideline.acknowledged')).toBe('Guidelines');
    expect(activityTypeLabel('user.logged_in')).toBe('Sign-in');
    expect(activityTypeLabel('user.created')).toBe('Team');
    expect(activityTypeLabel('company.registered')).toBe('Company');
  });
});

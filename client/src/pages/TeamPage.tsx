import { useState } from 'react';
import { Alert, Input, Select, Tabs, Typography } from 'antd';
import { SendOutlined, TeamOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useCan } from '../auth/usePermission';
import { useCompany, useGroups, useInvalidateTeam, useInvitations, useTeam } from '../api/queries';
import { PATHS } from '../layout/navigation';
import { InvitationsPanel } from '../components/team/InvitationsPanel';
import { InviteMembersModal } from '../components/team/InviteMembersModal';
import { MembersPanel } from '../components/team/MembersPanel';
import { RoleMigrationNotice } from '../components/team/RoleMigrationNotice';
import { usePageTitle } from '../layout/pageTitleContext';
import { ROLE_LABELS } from '../lib/format';
import type { InvitationFilter, Role, UserStatus } from '../types';
import { Button, Card, LinkButton, PageHeader } from '../ui';

const PAGE_SIZE = 20;
const FILTERS: InvitationFilter[] = ['open', 'attention', 'expired', 'revoked'];

function Stat({ value, label }: { value: number | undefined; label: string }) {
  return (
    <Card size="small" className="min-w-0 flex-1 basis-40">
      <div className="text-2xl font-semibold leading-8">{value ?? '–'}</div>
      <div className="text-[13px] text-gray-600">{label}</div>
    </Card>
  );
}

/** Team (mocks 07 and 13): members, roles and pending invitations. */
export function TeamPage() {
  usePageTitle('Team');
  const { user } = useAuth();
  const can = useCan();
  const manage = can('team.manage');
  const { data: company } = useCompany();
  const invalidate = useInvalidateTeam();
  const [params, setParams] = useSearchParams();
  // ?invite=1 (e.g. from Home) opens the invite dialog straight away.
  const [inviting, setInviting] = useState(() => manage && params.get('invite') === '1');

  const tab = manage && params.get('tab') === 'invitations' ? 'invitations' : 'members';
  const filterParam = params.get('filter') as InvitationFilter | null;
  const filter: InvitationFilter =
    filterParam && FILTERS.includes(filterParam) ? filterParam : 'open';
  const search = params.get('search') ?? '';
  const role = (params.get('role') as Role | null) ?? undefined;
  const status = (params.get('status') as UserStatus | null) ?? undefined;
  const groupId = Number(params.get('group')) || undefined;
  const { data: groups = [] } = useGroups();
  const page = Number(params.get('page')) || 1;

  const team = useTeam({
    search: search || undefined,
    role,
    status,
    groupId,
    page,
    pageSize: PAGE_SIZE,
  });
  const invitations = useInvitations(filter, manage);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  const stats = team.data?.stats;
  const counts = invitations.data?.counts;
  const companyName = company?.name ?? 'your company';

  return (
    <div>
      <PageHeader
        title="Team"
        description={
          manage
            ? `People in ${companyName} and what they can do. Invited people set their own password.`
            : `People in ${companyName} and their roles.`
        }
        actions={
          manage ? (
            <>
              {can('categories.manage') && (
                <LinkButton to={`${PATHS.access}#groups`} type="default" icon={<TeamOutlined />}>
                  Manage groups
                </LinkButton>
              )}
              <Button icon={<SendOutlined />} onClick={() => setInviting(true)}>
                Invite members
              </Button>
            </>
          ) : undefined
        }
      />

      {manage && user && (
        <RoleMigrationNotice notice={team.data?.roleMigration ?? null} companyId={user.companyId} />
      )}

      {manage &&
        counts &&
        counts.attention > 0 &&
        !(tab === 'invitations' && filter === 'attention') && (
          <Alert
            type="warning"
            showIcon
            className="mb-4"
            message={`${counts.attention} invitation${counts.attention === 1 ? '' : 's'} couldn't be delivered`}
            description="Check the address and resend."
            action={
              <Button
                size="small"
                onClick={() => update({ tab: 'invitations', filter: 'attention' })}
              >
                Review
              </Button>
            }
          />
        )}

      <div className="mb-4 flex flex-wrap gap-3">
        <Stat value={stats?.active} label="Active members" />
        {manage && (
          <Stat value={stats?.pendingInvitations ?? undefined} label="Pending invitations" />
        )}
        <Stat value={stats?.deactivated} label="Deactivated" />
        <Stat value={stats?.groups} label="Groups" />
      </div>

      <Card styles={{ body: { paddingTop: 4 } }}>
        <Tabs
          activeKey={tab}
          onChange={(key) => update({ tab: key === 'members' ? null : key })}
          items={[
            {
              key: 'members',
              label: (
                <span>
                  Members{' '}
                  {team.data && (
                    <Typography.Text type="secondary" className="text-xs">
                      {(stats?.active ?? 0) + (stats?.deactivated ?? 0)}
                    </Typography.Text>
                  )}
                </span>
              ),
              children: (
                <>
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Input.Search
                      allowClear
                      defaultValue={search}
                      placeholder="Search name or email"
                      aria-label="Search team members"
                      className="w-56"
                      onSearch={(value) => update({ search: value.trim() || null, page: null })}
                    />
                    <Select<Role | 'all'>
                      value={role ?? 'all'}
                      aria-label="Filter by role"
                      className="w-32"
                      onChange={(value) =>
                        update({ role: value === 'all' ? null : value, page: null })
                      }
                      options={[
                        { value: 'all', label: 'Role: All' },
                        ...(['admin', 'editor', 'viewer'] as Role[]).map((r) => ({
                          value: r,
                          label: ROLE_LABELS[r],
                        })),
                      ]}
                    />
                    {groups.length > 0 && (
                      <Select<number | 'all'>
                        value={groupId ?? 'all'}
                        aria-label="Filter by group"
                        className="w-40"
                        onChange={(value) =>
                          update({ group: value === 'all' ? null : String(value), page: null })
                        }
                        options={[
                          { value: 'all', label: 'Group: All' },
                          ...groups.map((g) => ({ value: g.id, label: g.name })),
                        ]}
                      />
                    )}
                    <Select<UserStatus | 'all'>
                      value={status ?? 'all'}
                      aria-label="Filter by status"
                      className="w-36"
                      onChange={(value) =>
                        update({ status: value === 'all' ? null : value, page: null })
                      }
                      options={[
                        { value: 'all', label: 'Status: All' },
                        { value: 'active', label: 'Active' },
                        { value: 'deactivated', label: 'Deactivated' },
                      ]}
                    />
                  </div>
                  <MembersPanel
                    data={team.data}
                    loading={team.isLoading || team.isFetching}
                    currentUserId={user?.id ?? 0}
                    canManage={manage}
                    page={page}
                    onPageChange={(next) => update({ page: next > 1 ? String(next) : null })}
                    onChanged={invalidate}
                  />
                </>
              ),
            },
            ...(manage
              ? [
                  {
                    key: 'invitations',
                    label: (
                      <span>
                        Pending invitations{' '}
                        {counts && (
                          <Typography.Text type="secondary" className="text-xs">
                            {counts.open}
                          </Typography.Text>
                        )}
                      </span>
                    ),
                    children: (
                      <InvitationsPanel
                        data={invitations.data}
                        loading={invitations.isLoading || invitations.isFetching}
                        filter={filter}
                        onFilterChange={(next) => update({ filter: next === 'open' ? null : next })}
                        onChanged={invalidate}
                      />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {manage && (
        <InviteMembersModal
          open={inviting}
          onClose={() => {
            setInviting(false);
            if (params.has('invite')) update({ invite: null });
          }}
          onInvited={() => {
            invalidate();
            update({ tab: 'invitations', filter: null, invite: null });
          }}
        />
      )}
    </div>
  );
}

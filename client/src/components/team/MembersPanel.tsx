import { Dropdown, Modal, Select, Table, Typography, message, type TableColumnsType } from 'antd';
import { MailOutlined, MoreOutlined, StopOutlined, TeamOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { EditMemberGroupsModal } from './EditMemberGroupsModal';
import {
  deactivateMember,
  reactivateMember,
  sendPasswordReset,
  updateMember,
} from '../../api/users';
import { getApiErrorMessage } from '../../api/errors';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, personName } from '../../lib/format';
import type { Role, TeamList, TeamMember } from '../../types';
import { AckProgress, Button, EmptyState, RelativeTime, RoleBadge, UserAvatar } from '../../ui';
import { useIsMobile } from '../../layout/useIsMobile';

/** Columns kept on phones, so the table fits without sideways scrolling. */
const MOBILE_COLUMNS = ['member', 'role', 'actions'];

const ROLE_OPTIONS = (['admin', 'editor', 'viewer'] as Role[]).map((r) => ({
  value: r,
  label: ROLE_LABELS[r],
}));

export interface MembersPanelProps {
  data: TeamList | undefined;
  loading: boolean;
  currentUserId: number;
  /** Admins can change roles and deactivate; everyone else sees the team read-only. */
  canManage: boolean;
  page: number;
  onPageChange: (page: number) => void;
  onChanged: () => void;
}

function StatusDot({ member }: { member: TeamMember }) {
  const active = member.status === 'active';
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${active ? 'bg-green-600' : 'bg-gray-400'}`}
      />
      {active ? 'Active' : 'Deactivated'}
    </span>
  );
}

/** Mock 07: members with role, status, last activity and acknowledgment progress. */
export function MembersPanel({
  data,
  loading,
  currentUserId,
  canManage,
  page,
  onPageChange,
  onChanged,
}: MembersPanelProps) {
  // On phones only member, role and actions are shown, so the table fits without scrolling.
  const isMobile = useIsMobile();
  const [editingGroups, setEditingGroups] = useState<TeamMember | null>(null);
  async function run(action: () => Promise<unknown>, success: string, failure: string) {
    try {
      await action();
      message.success(success);
      onChanged();
    } catch (error) {
      message.error(getApiErrorMessage(error, failure));
    }
  }

  function changeRole(member: TeamMember, role: Role) {
    const name = personName(member);
    const article = role === 'viewer' ? 'a' : 'an';
    Modal.confirm({
      title: `Make ${name} ${article} ${ROLE_LABELS[role]}?`,
      content: (
        <>
          <p className="!mb-2">{ROLE_DESCRIPTIONS[role]}</p>
          {member.role === 'admin' && (
            <p className="!mb-0">They'll lose access to the team, categories and settings.</p>
          )}
        </>
      ),
      okText: `Make ${ROLE_LABELS[role]}`,
      onOk: () =>
        run(
          () => updateMember(member.id, { role }),
          `${name} is now ${article} ${ROLE_LABELS[role]}`,
          'Could not change the role',
        ),
    });
  }

  function deactivate(member: TeamMember) {
    const name = personName(member);
    Modal.confirm({
      title: `Deactivate ${name}?`,
      content:
        "They're signed out right away and can't sign in. Their guidelines, versions and acknowledgment history are kept, and you can reactivate them at any time.",
      okText: 'Deactivate',
      okButtonProps: { danger: true },
      onOk: () =>
        run(() => deactivateMember(member.id), `${name} was deactivated`, 'Could not deactivate'),
    });
  }

  const columns: TableColumnsType<TeamMember> = [
    {
      title: 'Member',
      key: 'member',
      render: (_, m) => {
        const inactive = m.status !== 'active';
        return (
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar email={m.email} name={m.name} size="default" muted={inactive} />
            <div className="min-w-0">
              <div className="truncate">
                <span className={`font-semibold ${inactive ? 'text-gray-600' : ''}`}>
                  {personName(m)}
                </span>
                {m.id === currentUserId ? (
                  <Typography.Text type="secondary"> (you)</Typography.Text>
                ) : m.registeredCompany ? (
                  <Typography.Text type="secondary"> (registered the company)</Typography.Text>
                ) : null}
              </div>
              <div className="truncate text-xs text-gray-600">{m.email}</div>
              {isMobile && inactive && <div className="text-xs text-gray-600">Deactivated</div>}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Role',
      key: 'role',
      width: isMobile ? 110 : 150,
      render: (_, m) =>
        canManage && m.id !== currentUserId && m.status === 'active' ? (
          <Select<Role>
            size="small"
            value={m.role}
            options={ROLE_OPTIONS}
            onChange={(role) => changeRole(m, role)}
            aria-label={`Role for ${personName(m)}`}
            className="w-[110px]"
          />
        ) : (
          <RoleBadge role={m.role} />
        ),
    },
    {
      title: 'Groups',
      key: 'groups',
      width: 180,
      render: (_, m) =>
        m.groups.length ? (
          <span className="text-[13px]">{m.groups.map((g) => g.name).join(', ')}</span>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    { title: 'Status', key: 'status', width: 130, render: (_, m) => <StatusDot member={m} /> },
    {
      title: 'Last active',
      key: 'lastActive',
      width: 130,
      render: (_, m) =>
        m.lastActiveAt ? (
          <RelativeTime value={m.lastActiveAt} />
        ) : (
          <Typography.Text type="secondary">Never</Typography.Text>
        ),
    },
    {
      title: 'Guidelines acknowledged',
      key: 'acks',
      width: 190,
      render: (_, m) =>
        m.status === 'active' && m.visibleGuidelines > 0 ? (
          // Out of the published guidelines *they* can see (M5).
          <AckProgress acknowledged={m.acknowledgedCount} total={m.visibleGuidelines} />
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    ...(canManage
      ? [
          {
            title: <span className="sr-only">Actions</span>,
            key: 'actions',
            width: isMobile ? 100 : 120,
            align: 'right' as const,
            render: (_: unknown, m: TeamMember) => {
              if (m.id === currentUserId)
                return <Typography.Text type="secondary">You</Typography.Text>;
              const name = personName(m);
              if (m.status !== 'active') {
                return (
                  <Button
                    size="small"
                    type="default"
                    onClick={() =>
                      run(
                        () => reactivateMember(m.id),
                        `${name} can sign in again`,
                        'Could not reactivate',
                      )
                    }
                  >
                    Reactivate
                  </Button>
                );
              }
              return (
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: [
                      {
                        key: 'groups',
                        icon: <TeamOutlined />,
                        label: 'Edit groups',
                        onClick: () => setEditingGroups(m),
                      },
                      {
                        key: 'reset',
                        icon: <MailOutlined />,
                        label: 'Send password reset',
                        onClick: () =>
                          run(
                            () => sendPasswordReset(m.id),
                            `Password reset email sent to ${m.email}`,
                            'Could not send the email',
                          ),
                      },
                      { type: 'divider' as const },
                      {
                        key: 'deactivate',
                        icon: <StopOutlined />,
                        label: 'Deactivate (signs out now)',
                        danger: true,
                        onClick: () => deactivate(m),
                      },
                    ],
                  }}
                >
                  <Button
                    size="small"
                    type="text"
                    icon={<MoreOutlined />}
                    aria-label={`Actions for ${name}`}
                  />
                </Dropdown>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <Table<TeamMember>
        rowKey="id"
        size="middle"
        loading={loading}
        columns={isMobile ? columns.filter((c) => MOBILE_COLUMNS.includes(String(c.key))) : columns}
        dataSource={data?.items ?? []}
        scroll={isMobile ? undefined : { x: 1080 }}
        tableLayout={isMobile ? 'fixed' : undefined}
        pagination={{
          current: page,
          pageSize: data?.pageSize ?? 20,
          total: data?.total ?? 0,
          onChange: onPageChange,
          showSizeChanger: false,
          hideOnSinglePage: true,
        }}
        locale={{ emptyText: <EmptyState message="No one matches these filters" /> }}
      />
      <EditMemberGroupsModal
        member={editingGroups}
        onClose={() => setEditingGroups(null)}
        onSaved={onChanged}
      />
    </>
  );
}

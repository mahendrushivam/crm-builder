import { useState } from 'react';
import {
  Dropdown,
  Modal,
  Segmented,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
  type TableColumnsType,
} from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  LinkOutlined,
  MailOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import { createInvitationLink, resendInvitation, revokeInvitation } from '../../api/invitations';
import { getApiErrorMessage } from '../../api/errors';
import { formatRelative } from '../../lib/format';
import type { Invitation, InvitationFilter, InvitationList } from '../../types';
import { Button, EmptyState, RelativeTime, RoleBadge, UserAvatar } from '../../ui';
import { useIsMobile } from '../../layout/useIsMobile';
import { FixResendModal } from './FixResendModal';
import { InviteLinkResult } from './InviteLinkResult';
import { deliveryView, needsFix } from './DeliveryStatus';

/** Columns kept on phones, so the table fits without sideways scrolling. */
const MOBILE_COLUMNS = ['invitee', 'actions'];

const FILTER_LABELS: Record<InvitationFilter, string> = {
  open: 'Open',
  attention: 'Needs attention',
  expired: 'Expired',
  revoked: 'Revoked',
};

const EMPTY: Record<InvitationFilter, string> = {
  open: 'No pending invitations',
  attention: 'Every invitation was delivered',
  expired: 'No expired invitations',
  revoked: 'No revoked or declined invitations',
};

export interface InvitationsPanelProps {
  data: InvitationList | undefined;
  loading: boolean;
  filter: InvitationFilter;
  onFilterChange: (filter: InvitationFilter) => void;
  onChanged: () => void;
}

/** Mock 13: pending invitations with delivery status, resend / fix & resend / copy link / revoke. */
export function InvitationsPanel({
  data,
  loading,
  filter,
  onFilterChange,
  onChanged,
}: InvitationsPanelProps) {
  const [fixing, setFixing] = useState<Invitation | null>(null);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  // On phones: invitee (with delivery status underneath) and actions only.
  const isMobile = useIsMobile();

  async function resend(invitation: Invitation) {
    setBusy(invitation.id);
    try {
      await resendInvitation(invitation.id);
      message.success(`Invitation resent to ${invitation.email}`);
      onChanged();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not resend the invitation'));
    } finally {
      setBusy(null);
    }
  }

  function copyLink(invitation: Invitation) {
    Modal.confirm({
      title: `Create a new invite link for ${invitation.email}?`,
      content: 'You can share it yourself. The link in the earlier email stops working.',
      okText: 'Create link',
      onOk: async () => {
        try {
          const { inviteUrl } = await createInvitationLink(invitation.id);
          setLink({ email: invitation.email, url: inviteUrl });
          onChanged();
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Could not create a link'));
        }
      },
    });
  }

  function revoke(invitation: Invitation) {
    Modal.confirm({
      title: `Revoke the invitation for ${invitation.email}?`,
      content: 'The link stops working immediately. You can invite them again later.',
      okText: 'Revoke',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await revokeInvitation(invitation.id);
          message.success('Invitation revoked');
          onChanged();
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Could not revoke the invitation'));
        }
      },
    });
  }

  const closed = filter === 'revoked';
  const columns: TableColumnsType<Invitation> = [
    {
      title: 'Invitee',
      key: 'invitee',
      render: (_, inv) => {
        const view = deliveryView(inv);
        const note =
          inv.state === 'expired'
            ? `Expired ${formatRelative(inv.expiresAt)}`
            : inv.state === 'declined'
              ? 'Declined the invitation'
              : inv.state === 'revoked'
                ? 'Revoked'
                : view.note;
        return (
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="grid h-8 w-8 flex-none place-items-center rounded-full bg-gray-100 text-gray-600"
            >
              <MailOutlined />
            </span>
            <div className="min-w-0">
              <div className="truncate font-semibold">{inv.email}</div>
              <div
                className={`truncate text-xs ${view.tone === 'error' && inv.state === 'pending' ? 'text-red-700' : 'text-gray-600'}`}
              >
                {note}
              </div>
              {isMobile && inv.state === 'pending' && <div className="mt-1">{view.tag}</div>}
            </div>
          </div>
        );
      },
    },
    { title: 'Role', key: 'role', width: 100, render: (_, inv) => <RoleBadge role={inv.role} /> },
    {
      title: 'Groups',
      key: 'groups',
      width: 140,
      render: (_, inv) =>
        inv.groups.length ? (
          <span className="text-[13px]">{inv.groups.map((g) => g.name).join(', ')}</span>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: 'Invited by',
      key: 'invitedBy',
      width: 150,
      render: (_, inv) => (
        <span className="flex items-center gap-2">
          <UserAvatar email={inv.invitedBy.email} name={inv.invitedBy.name} />
          <span className="truncate">{inv.invitedBy.name.split(' ')[0]}</span>
        </span>
      ),
    },
    {
      title: 'Sent',
      key: 'sent',
      width: 120,
      render: (_, inv) => <RelativeTime value={inv.lastSentAt ?? inv.createdAt} />,
    },
    {
      title: (
        <span>
          Delivery <span className="font-normal text-gray-600">(email)</span>
        </span>
      ),
      key: 'delivery',
      width: 190,
      render: (_, inv) =>
        inv.state === 'declined' ? (
          <Tag>Declined</Tag>
        ) : inv.state === 'revoked' ? (
          <Tag>Revoked</Tag>
        ) : (
          deliveryView(inv).tag
        ),
    },
    {
      title: 'Expires',
      key: 'expires',
      width: 110,
      render: (_, inv) =>
        inv.state === 'pending' ? (
          <span className="whitespace-nowrap">{formatRelative(inv.expiresAt)}</span>
        ) : (
          <Typography.Text type="secondary">
            {inv.state === 'expired' ? 'Expired' : '—'}
          </Typography.Text>
        ),
    },
    ...(closed
      ? []
      : [
          {
            title: <span className="sr-only">Actions</span>,
            key: 'actions',
            width: isMobile ? 150 : 170,
            align: 'right' as const,
            render: (_: unknown, inv: Invitation) => {
              const fix = needsFix(inv);
              const limited = inv.resendsLeft === 0;
              const resendButton = fix ? (
                <Button size="small" onClick={() => setFixing(inv)}>
                  Fix &amp; resend
                </Button>
              ) : (
                <Tooltip
                  title={limited ? 'Sent too many times today. Try again tomorrow.' : undefined}
                >
                  <Button
                    size="small"
                    type="default"
                    disabled={limited}
                    loading={busy === inv.id}
                    onClick={() => resend(inv)}
                    aria-label={`Resend invitation to ${inv.email}`}
                  >
                    {inv.state === 'expired' ? 'Renew & resend' : 'Resend'}
                  </Button>
                </Tooltip>
              );
              return (
                <span className="inline-flex items-center gap-1">
                  {resendButton}
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        {
                          key: 'link',
                          icon: <LinkOutlined />,
                          label: 'Copy invite link',
                          onClick: () => copyLink(inv),
                        },
                        {
                          key: 'fix',
                          icon: <EditOutlined />,
                          label: 'Change address…',
                          onClick: () => setFixing(inv),
                        },
                        { type: 'divider' as const },
                        {
                          key: 'revoke',
                          icon: <DeleteOutlined />,
                          label: 'Revoke',
                          danger: true,
                          onClick: () => revoke(inv),
                        },
                      ],
                    }}
                  >
                    <Button
                      size="small"
                      type="text"
                      icon={<MoreOutlined />}
                      aria-label={`More actions for ${inv.email}`}
                    />
                  </Dropdown>
                </span>
              );
            },
          },
        ]),
  ];

  const counts = data?.counts;
  return (
    <div>
      {/* Scrolls sideways on phones instead of clipping the first option. */}
      <div className="mb-3 flex overflow-x-auto sm:justify-end">
        <Segmented<InvitationFilter>
          value={filter}
          onChange={onFilterChange}
          options={(Object.keys(FILTER_LABELS) as InvitationFilter[]).map((key) => ({
            value: key,
            label:
              counts && key !== 'revoked'
                ? `${FILTER_LABELS[key]} (${counts[key]})`
                : FILTER_LABELS[key],
          }))}
        />
      </div>
      <Table<Invitation>
        rowKey="id"
        size="middle"
        loading={loading}
        columns={isMobile ? columns.filter((c) => MOBILE_COLUMNS.includes(String(c.key))) : columns}
        dataSource={data?.items ?? []}
        pagination={false}
        scroll={isMobile ? undefined : { x: 1100 }}
        tableLayout={isMobile ? 'fixed' : undefined}
        rowClassName={(inv) => (needsFix(inv) ? 'bg-red-50' : '')}
        locale={{ emptyText: <EmptyState message={EMPTY[filter]} /> }}
      />
      <FixResendModal invitation={fixing} onClose={() => setFixing(null)} onSent={onChanged} />
      <Modal
        open={link !== null}
        title="Invite link"
        onCancel={() => setLink(null)}
        footer={<Button onClick={() => setLink(null)}>Done</Button>}
        destroyOnHidden
      >
        {link && <InviteLinkResult email={link.email} url={link.url} />}
      </Modal>
    </div>
  );
}

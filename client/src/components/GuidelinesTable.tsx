import type { ReactNode } from 'react';
import { List, Table, Tag, type TableColumnsType } from 'antd';
import { CheckOutlined, FolderOutlined, InboxOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import type { Guideline } from '../types';
import { PATHS } from '../layout/navigation';
import { displayNameFromEmail, formatDate, formatFileSize } from '../lib/format';
import {
  AckProgress,
  Button,
  EmptyState,
  FileTypeIcon,
  RelativeTime,
  ReviewDateTag,
  UserAvatar,
} from '../ui';
import { GuidelineActionsMenu, type GuidelineAction } from './GuidelineActionsMenu';

interface GuidelinesTableProps {
  guidelines: Guideline[];
  loading: boolean;
  /** Report viewers: number of people in the company, for the acknowledgment column (else null). */
  memberCount: number | null;
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number, pageSize: number) => void;
  onAcknowledge: (id: number) => void;
  onAction: (action: GuidelineAction, guideline: Guideline) => void;
  /** Render as stacked cards (mobile). */
  compact?: boolean;
  /** Listing archived guidelines: show when each was archived instead of acknowledgment. */
  archivedView?: boolean;
  emptyState?: ReactNode;
}

function GuidelineTitle({
  guideline,
  showVersion,
}: {
  guideline: Guideline;
  showVersion?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <FileTypeIcon mimeType={guideline.mimeType} />
      <div className="min-w-0">
        <Link to={PATHS.guideline(guideline.id)} className="font-semibold">
          {guideline.title}
        </Link>
        {guideline.status === 'draft' ? (
          <Tag color="orange" className="!ml-2 !mr-0 align-middle">
            Draft · not published
          </Tag>
        ) : (
          showVersion && <Tag className="!ml-2 !mr-0 align-middle">v{guideline.version}</Tag>
        )}
        {guideline.hasDraft && guideline.status !== 'draft' && (
          <Tag color="orange" className="!ml-1 !mr-0 align-middle">
            Draft v{guideline.version + 1}
          </Tag>
        )}
        <div className="flex min-w-0 items-center gap-1 text-xs text-gray-600">
          <FolderOutlined aria-hidden="true" />
          <span className="truncate">
            {guideline.categoryName} · {formatFileSize(guideline.fileSize)}
            {guideline.description ? ` · ${guideline.description}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}

function MyAcknowledgment({
  guideline,
  onAcknowledge,
}: {
  guideline: Guideline;
  onAcknowledge: (id: number) => void;
}) {
  if (guideline.status === 'draft') {
    return <Tag>Not published yet</Tag>;
  }
  if (guideline.status === 'archived') {
    return (
      <Tag icon={<InboxOutlined />}>
        Archived{guideline.archivedAt ? ` ${formatDate(guideline.archivedAt)}` : ''}
      </Tag>
    );
  }
  if (guideline.acknowledgedAt) {
    return (
      <Tag color="green" icon={<CheckOutlined />}>
        Acknowledged
      </Tag>
    );
  }
  return (
    <Button
      size="small"
      icon={<CheckOutlined />}
      onClick={() => onAcknowledge(guideline.id)}
      aria-label={`Acknowledge ${guideline.title}`}
    >
      Acknowledge
    </Button>
  );
}

export function GuidelinesTable({
  guidelines,
  loading,
  memberCount,
  total,
  page,
  pageSize,
  onPageChange,
  onAcknowledge,
  onAction,
  compact,
  emptyState,
  archivedView = false,
}: GuidelinesTableProps) {
  // Report viewers (admins) see team progress; everyone else sees their own status.
  const showTeamProgress = memberCount !== null;
  const pagination = {
    current: page,
    pageSize,
    total,
    onChange: onPageChange,
    showSizeChanger: false,
    hideOnSinglePage: true,
  };
  const empty = emptyState ?? <EmptyState message="No guidelines uploaded yet" />;

  if (compact) {
    return (
      <List
        loading={loading}
        dataSource={guidelines}
        pagination={total > pageSize ? { ...pagination, size: 'small', align: 'center' } : false}
        locale={{ emptyText: empty }}
        renderItem={(guideline) => (
          <List.Item className="!block">
            <div className="flex items-start justify-between gap-2">
              <GuidelineTitle guideline={guideline} />
              <GuidelineActionsMenu guideline={guideline} onAction={onAction} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
              <Tag className="!m-0">v{guideline.version}</Tag>
              <span>
                Updated <RelativeTime value={guideline.updatedAt} />
              </span>
              {guideline.reviewDate && <ReviewDateTag reviewDate={guideline.reviewDate} />}
            </div>
            <div className="mt-2">
              <MyAcknowledgment guideline={guideline} onAcknowledge={onAcknowledge} />
            </div>
          </List.Item>
        )}
      />
    );
  }

  const columns: TableColumnsType<Guideline> = [
    {
      // Takes the remaining width; its meta line truncates instead of pushing columns off-screen.
      title: 'Guideline',
      key: 'title',
      render: (_, guideline) => <GuidelineTitle guideline={guideline} showVersion />,
    },
    {
      title: 'Review',
      dataIndex: 'reviewDate',
      key: 'reviewDate',
      width: 165,
      render: (reviewDate: string | null) => <ReviewDateTag reviewDate={reviewDate} compact />,
    },
    {
      title: 'Owner',
      dataIndex: 'ownerEmail',
      key: 'owner',
      width: 150,
      render: (email: string) => (
        <span className="flex min-w-0 items-center gap-2" title={email}>
          <UserAvatar email={email} />
          <span className="truncate">{displayNameFromEmail(email)}</span>
        </span>
      ),
    },
    archivedView
      ? {
          title: 'Archived on',
          dataIndex: 'archivedAt',
          key: 'archivedAt',
          width: 140,
          render: (archivedAt: string | null) => (archivedAt ? formatDate(archivedAt) : '—'),
        }
      : {
          title: showTeamProgress ? 'Acknowledged' : 'My acknowledgment',
          key: 'acknowledgment',
          width: 140,
          render: (_, guideline) =>
            showTeamProgress && guideline.status === 'published' ? (
              <AckProgress
                acknowledged={guideline.acknowledgedCount ?? 0}
                // Each guideline's audience: active people who can see its category (M5).
                total={guideline.audienceCount ?? memberCount ?? 0}
              />
            ) : (
              <MyAcknowledgment guideline={guideline} onAcknowledge={onAcknowledge} />
            ),
        },
    {
      title: 'Updated',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 130,
      render: (updatedAt: string) => <RelativeTime value={updatedAt} />,
    },
    {
      title: <span className="sr-only">Actions</span>,
      key: 'actions',
      width: 56,
      render: (_, guideline) => <GuidelineActionsMenu guideline={guideline} onAction={onAction} />,
    },
  ];

  return (
    <Table
      rowKey="id"
      columns={columns}
      dataSource={guidelines}
      loading={loading}
      pagination={pagination}
      tableLayout="fixed"
      // Scroll only when the card is genuinely narrower than this (e.g. tablets).
      scroll={{ x: 860 }}
      locale={{ emptyText: empty }}
    />
  );
}

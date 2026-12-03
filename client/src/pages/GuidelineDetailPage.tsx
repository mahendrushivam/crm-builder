import {
  Alert,
  Card,
  Descriptions,
  Dropdown,
  Skeleton,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CheckOutlined,
  DeleteOutlined,
  DiffOutlined,
  DownloadOutlined,
  EditOutlined,
  FormOutlined,
  ExclamationCircleOutlined,
  FolderOutlined,
  InboxOutlined,
  MoreOutlined,
  RollbackOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import { downloadGuidelineUrl } from '../api/guidelines';
import { useAcknowledgeGuideline, useGuideline, useGuidelineVersions } from '../api/queries';
import { AcknowledgmentReport } from '../components/AcknowledgmentReport';
import { GuidelineAccessPanel } from '../components/GuidelineAccessPanel';
import { GuidelinePreview } from '../components/GuidelinePreview';
import { ChangeTypeTag } from '../components/ChangeTypeTag';
import { VersionHistory } from '../components/VersionHistory';
import { useGuidelineActions } from '../components/useGuidelineActions';
import { usePageTitle } from '../layout/pageTitleContext';
import { useIsMobile } from '../layout/useIsMobile';
import { PATHS } from '../layout/navigation';
import {
  displayNameFromEmail,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatRelative,
} from '../lib/format';
import type { GuidelineDetail } from '../types';
import {
  AckProgress,
  Button,
  EmptyState,
  FileTypeIcon,
  LinkButton,
  RelativeTime,
  ReviewDateTag,
  UserAvatar,
} from '../ui';

type Tab = 'overview' | 'versions' | 'acknowledgments' | 'access';

function dueLabel(ackDueAt: string | null) {
  if (!ackDueAt) return null;
  const overdue = new Date(ackDueAt) < new Date();
  return overdue
    ? `was due ${formatDate(ackDueAt)}`
    : `by ${formatDate(ackDueAt)} (${formatRelative(ackDueAt)})`;
}

function AcknowledgeBanner({ guideline }: { guideline: GuidelineDetail }) {
  const acknowledge = useAcknowledgeGuideline();
  const isMobile = useIsMobile();
  const last = guideline.lastAcknowledgment;
  const needsVersions = !guideline.acknowledgedAt && last !== null;
  const { data: versions } = useGuidelineVersions(guideline.id, needsVersions);

  if (guideline.acknowledgedAt) {
    const version = last?.versionNumber ?? guideline.version;
    return (
      <Alert
        type="success"
        showIcon
        icon={<CheckCircleOutlined />}
        className="mb-4"
        message={
          version === guideline.version
            ? `You acknowledged v${version} on ${formatDate(guideline.acknowledgedAt)}.`
            : `You're up to date: you acknowledged v${version}, and later changes were minor.`
        }
      />
    );
  }

  async function handleAcknowledge() {
    try {
      await acknowledge.mutateAsync(guideline.id);
      message.success(`Thanks, you've acknowledged v${guideline.version}`);
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to acknowledge guideline'));
    }
  }

  const lastVersionId = versions?.find((v) => v.versionNumber === last?.versionNumber)?.id;
  const due = dueLabel(guideline.ackDueAt);
  const button = (
    <Button icon={<CheckOutlined />} loading={acknowledge.isPending} onClick={handleAcknowledge}>
      I have read v{guideline.version}
    </Button>
  );
  const compareLink =
    lastVersionId && guideline.currentVersionId ? (
      <LinkButton
        to={PATHS.compare(guideline.id, lastVersionId, guideline.currentVersionId)}
        type="default"
        icon={<DiffOutlined />}
      >
        See what changed
      </LinkButton>
    ) : null;

  const title = last
    ? 'This guideline changed since you last acknowledged it'
    : 'Please read this guideline and acknowledge it';
  const text = last
    ? `You acknowledged v${last.versionNumber} on ${formatDate(last.acknowledgedAt)}. v${guideline.version} is a material change. Please review it and acknowledge${due ? ` ${due}` : ''}.`
    : `Let your team know you have read and understood it${due ? ` (${due})` : ''}.`;

  return (
    <Alert
      type="warning"
      showIcon
      icon={<ExclamationCircleOutlined />}
      className="mb-4"
      message={title}
      // On phones the buttons go under the text instead of squeezing it into a narrow column.
      description={
        isMobile ? (
          <>
            <div className="mb-3">{text}</div>
            <div className="flex flex-wrap gap-2">
              {compareLink}
              {button}
            </div>
          </>
        ) : (
          text
        )
      }
      action={
        isMobile ? undefined : (
          <div className="flex gap-2">
            {compareLink}
            {button}
          </div>
        )
      }
    />
  );
}

function WhatChangedCard({ guideline }: { guideline: GuidelineDetail }) {
  if (!guideline.changeSummary || guideline.status === 'draft') return null;
  return (
    <Card title={`What changed in v${guideline.version}`} size="small">
      <div className="mb-2 flex items-center gap-2 text-[13px]">
        {guideline.publishedByEmail && <UserAvatar email={guideline.publishedByEmail} />}
        <span>
          <Typography.Text strong>
            {displayNameFromEmail(guideline.publishedByEmail ?? guideline.uploadedByEmail)}
          </Typography.Text>{' '}
          <Typography.Text type="secondary">
            published {guideline.publishedAt ? formatRelative(guideline.publishedAt) : ''}
          </Typography.Text>
        </span>
      </div>
      <Typography.Paragraph className="!mb-2">“{guideline.changeSummary}”</Typography.Paragraph>
      <ChangeTypeTag changeType={guideline.changeType} />
    </Card>
  );
}

function DetailsCard({
  guideline,
  onOpenAcks,
}: {
  guideline: GuidelineDetail;
  onOpenAcks: () => void;
}) {
  return (
    <Card title="Details" size="small">
      {guideline.description && (
        <Typography.Paragraph>{guideline.description}</Typography.Paragraph>
      )}
      <Descriptions
        column={1}
        size="small"
        colon={false}
        items={[
          { key: 'category', label: 'Category', children: guideline.categoryName },
          {
            key: 'owner',
            label: 'Owner',
            children: (
              <span className="flex items-center gap-2">
                <UserAvatar email={guideline.ownerEmail} />{' '}
                {displayNameFromEmail(guideline.ownerEmail)}
              </span>
            ),
          },
          { key: 'version', label: 'Version', children: `v${guideline.version}` },
          {
            key: 'file',
            label: 'File',
            children: (
              <span className="flex items-center gap-2">
                <FileTypeIcon mimeType={guideline.mimeType} size="small" />{' '}
                {formatFileSize(guideline.fileSize)}
              </span>
            ),
          },
          {
            key: 'uploader',
            label: 'Latest upload',
            children: `${displayNameFromEmail(guideline.uploadedByEmail)}, ${formatDateTime(guideline.updatedAt)}`,
          },
          { key: 'created', label: 'First uploaded', children: formatDate(guideline.createdAt) },
          {
            key: 'review',
            label: 'Review',
            children: <ReviewDateTag reviewDate={guideline.reviewDate} />,
          },
          ...(guideline.permissions.viewReports &&
          guideline.memberCount !== null &&
          guideline.status !== 'archived'
            ? [
                {
                  key: 'acks',
                  label: 'Acknowledged',
                  children: (
                    <button
                      type="button"
                      onClick={onOpenAcks}
                      className="cursor-pointer border-0 bg-transparent p-0"
                    >
                      <AckProgress
                        acknowledged={guideline.acknowledgedCount ?? 0}
                        total={guideline.memberCount}
                      />
                    </button>
                  ),
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}

export function GuidelineDetailPage() {
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const isMobile = useIsMobile();
  const { data: guideline, isLoading, error } = useGuideline(id);
  const actions = useGuidelineActions({
    onDeleted: () => navigate(`${PATHS.guidelines}?view=archived`),
  });

  usePageTitle(guideline?.title ?? null);

  const archived = guideline?.status === 'archived';
  const unpublished = guideline?.status === 'draft';
  const can = guideline?.permissions;
  const showAcks = Boolean(can?.viewReports) && !archived && !unpublished;
  const requestedTab = params.get('tab') as Tab | null;
  // Who can see it (M5): for people who see reports, including on drafts and archived guidelines.
  const showAccess = Boolean(can?.viewReports);
  const tab: Tab =
    requestedTab === 'versions' ||
    (requestedTab === 'acknowledgments' && showAcks) ||
    (requestedTab === 'access' && showAccess)
      ? requestedTab
      : 'overview';

  function setTab(next: Tab) {
    const nextParams = new URLSearchParams(params);
    if (next === 'overview') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  }

  if (isLoading || (!guideline && !error)) {
    return <Skeleton active paragraph={{ rows: 8 }} />;
  }

  if (error || !guideline || !can) {
    const status = getApiErrorStatus(error);
    const notFound = status === 404 || status === 403;
    return (
      <Card>
        <EmptyState
          message={notFound ? 'Guideline not found' : 'Could not load this guideline'}
          description={
            notFound
              ? 'It may have been deleted or archived, or you may not have access to it.'
              : 'Please try again in a moment.'
          }
          action={
            <LinkButton to={PATHS.guidelines} type="default">
              Back to guidelines
            </LinkButton>
          }
        />
      </Card>
    );
  }

  const moreItems = [
    ...(can.archive && !archived && !unpublished
      ? [{ key: 'archive', icon: <InboxOutlined />, label: 'Archive…' }]
      : []),
    ...(can.delete && archived
      ? [{ key: 'delete', icon: <DeleteOutlined />, label: 'Delete permanently…', danger: true }]
      : []),
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <FileTypeIcon mimeType={guideline.mimeType} />
          <div className="min-w-0">
            <Typography.Title level={1} className="!mb-1 !text-[22px] !font-semibold !leading-8">
              {guideline.title}
            </Typography.Title>
            <div className="flex flex-wrap items-center gap-2">
              {archived && <Tag icon={<InboxOutlined />}>Archived</Tag>}
              {unpublished && <Tag color="orange">Draft · not published</Tag>}
              {!archived && !unpublished && <Tag color="green">Published</Tag>}
              {!unpublished && <Tag color="blue">v{guideline.version} · current</Tag>}
              {guideline.hasDraft && !unpublished && (
                <Link to="?tab=versions">
                  <Tag color="orange" icon={<FormOutlined />}>
                    Draft v{guideline.version + 1} in progress
                  </Tag>
                </Link>
              )}
              <Tag icon={<FolderOutlined />}>{guideline.categoryName}</Tag>
              <ReviewDateTag reviewDate={guideline.reviewDate} />
              <Typography.Text type="secondary" className="text-[13px]">
                Owner: {displayNameFromEmail(guideline.ownerEmail)} · updated{' '}
                <RelativeTime value={guideline.updatedAt} />
              </Typography.Text>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            href={downloadGuidelineUrl(guideline.id)}
            type="default"
            icon={<DownloadOutlined />}
          >
            Download
          </Button>
          {can.edit && !archived && (
            <>
              <Button
                type="default"
                icon={<EditOutlined />}
                onClick={() => actions.run('edit', guideline)}
              >
                Edit details
              </Button>
              <Button
                icon={<UploadOutlined />}
                onClick={() => actions.run('uploadVersion', guideline)}
              >
                {unpublished ? 'Publish…' : guideline.hasDraft ? 'Continue draft' : 'New version'}
              </Button>
            </>
          )}
          {can.archive && archived && (
            <Button icon={<RollbackOutlined />} onClick={() => actions.run('unarchive', guideline)}>
              Restore
            </Button>
          )}
          {moreItems.length > 0 && (
            <Dropdown
              trigger={['click']}
              menu={{
                items: moreItems,
                onClick: ({ key }) => actions.run(key as 'archive' | 'delete', guideline),
              }}
            >
              <Button type="default" icon={<MoreOutlined />} aria-label="More actions" />
            </Dropdown>
          )}
        </div>
      </div>

      {archived ? (
        <Alert
          type="info"
          showIcon
          icon={<InboxOutlined />}
          className="mb-4"
          message={`Archived${guideline.archivedAt ? ` on ${formatDate(guideline.archivedAt)}` : ''}`}
          description="This guideline is hidden from your team and can't be acknowledged. Restore it to make it visible again."
        />
      ) : unpublished ? (
        <Alert
          type="info"
          showIcon
          icon={<FormOutlined />}
          className="mb-4"
          message="Not published yet"
          description="Only people who can edit this guideline can see it. Publish it when it's ready to share."
          action={
            can.edit ? (
              <Button onClick={() => actions.run('uploadVersion', guideline)}>Publish v1…</Button>
            ) : undefined
          }
        />
      ) : (
        <AcknowledgeBanner guideline={guideline} />
      )}

      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as Tab)}
        items={[
          {
            key: 'overview',
            label: 'Overview',
            children: (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
                <GuidelinePreview guideline={guideline} />
                <div className="flex flex-col gap-4">
                  <WhatChangedCard guideline={guideline} />
                  <DetailsCard guideline={guideline} onOpenAcks={() => setTab('acknowledgments')} />
                </div>
              </div>
            ),
          },
          {
            key: 'versions',
            // Short labels on phones, so all tabs fit without antd's overflow menu.
            label: isMobile
              ? 'Versions'
              : `Versions (${guideline.version}${guideline.hasDraft || unpublished ? ' + draft' : ''})`,
            children: (
              <VersionHistory
                guideline={guideline}
                memberCount={guideline.memberCount}
                onContinueDraft={() => actions.run('uploadVersion', guideline)}
              />
            ),
          },
          ...(showAcks
            ? [
                {
                  key: 'acknowledgments',
                  label: `${isMobile ? 'Acks' : 'Acknowledgments'}${
                    guideline.memberCount !== null
                      ? ` (${guideline.acknowledgedCount ?? 0}/${guideline.memberCount})`
                      : ''
                  }`,
                  children: <AcknowledgmentReport guideline={guideline} />,
                },
              ]
            : []),
          ...(showAccess
            ? [
                {
                  key: 'access',
                  label: 'Access',
                  children: <GuidelineAccessPanel guidelineId={guideline.id} />,
                },
              ]
            : []),
        ]}
      />

      {actions.modals}
    </div>
  );
}

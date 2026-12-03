import { Card, List, Progress, Skeleton, Tag, Typography } from 'antd';
import {
  CheckOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  RightOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useCan } from '../auth/usePermission';
import { useCompany, useGuidelineSummary, useGuidelines } from '../api/queries';
import { usePageTitle } from '../layout/pageTitleContext';
import { PATHS } from '../layout/navigation';
import { daysUntil, displayNameFromEmail } from '../lib/format';
import type { Guideline } from '../types';
import { EmptyState, FileTypeIcon, LinkButton, PageHeader, RelativeTime } from '../ui';

function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Icon, title and meta; the action wraps underneath on narrow screens instead of squeezing the text. */
function DueTag({ ackDueAt }: { ackDueAt: string | null }) {
  if (!ackDueAt) return null;
  const days = daysUntil(ackDueAt);
  if (days < 0) {
    return (
      <Tag color="red" icon={<ClockCircleOutlined />}>
        Overdue
      </Tag>
    );
  }
  return (
    <Tag
      color={days <= 3 ? 'red' : days <= 7 ? 'orange' : undefined}
      icon={<ClockCircleOutlined />}
    >
      {days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`}
    </Tag>
  );
}

function GuidelineRow({
  guideline,
  action,
  showChange,
}: {
  guideline: Guideline;
  action: React.ReactNode;
  showChange?: boolean;
}) {
  return (
    <List.Item className="!flex-wrap gap-x-4 gap-y-2">
      <div className="flex min-w-[220px] flex-1 items-start gap-3">
        <FileTypeIcon mimeType={guideline.mimeType} />
        <div className="min-w-0">
          <Link to={PATHS.guideline(guideline.id)} className="font-semibold">
            {guideline.title}
          </Link>
          <Typography.Paragraph type="secondary" className="!mb-0 text-[13px]">
            v{guideline.version} · updated <RelativeTime value={guideline.updatedAt} /> by{' '}
            {displayNameFromEmail(guideline.publishedByEmail ?? guideline.uploadedByEmail)}
          </Typography.Paragraph>
          {showChange && guideline.changeSummary && guideline.version > 1 && (
            <Typography.Paragraph
              className="!mb-0 !mt-1 text-[13px] text-gray-800"
              ellipsis={{ rows: 2 }}
            >
              “{guideline.changeSummary}”
            </Typography.Paragraph>
          )}
        </div>
      </div>
      <div className="flex flex-none items-center gap-2">
        {showChange && <DueTag ackDueAt={guideline.ackDueAt} />}
        {action}
      </div>
    </List.Item>
  );
}

export function HomePage() {
  usePageTitle('Home');
  const can = useCan();
  const canCreate = can('guidelines.create');
  const isAdmin = can('team.manage');
  const { data: company } = useCompany();
  const { data: summary, isLoading: summaryLoading } = useGuidelineSummary();
  const { data: pending, isLoading: pendingLoading } = useGuidelines({
    needsMyAck: true,
    pageSize: 5,
    sort: 'due',
  });
  const { data: recent, isLoading: recentLoading } = useGuidelines({ pageSize: 5 });

  const percent =
    summary && summary.total > 0 ? Math.round((summary.acknowledged / summary.total) * 100) : 0;

  if (summary && summary.total === 0) {
    return (
      <div>
        <PageHeader title={`Welcome to ${company?.name ?? 'your workspace'}`} />
        <Card>
          {isAdmin ? (
            <EmptyState
              message="Let's set up your company's guidelines"
              description="Upload your first policy, then invite your team so they can read and acknowledge it."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <LinkButton to={`${PATHS.guidelines}?new=1`} icon={<PlusOutlined />}>
                    Upload your first guideline
                  </LinkButton>
                  <LinkButton to={`${PATHS.team}?invite=1`} type="default" icon={<TeamOutlined />}>
                    Invite your team
                  </LinkButton>
                </div>
              }
            />
          ) : (
            <EmptyState
              message="Nothing to read yet"
              description="When your company shares guidelines, they'll appear here."
              action={
                canCreate ? (
                  <LinkButton to={`${PATHS.guidelines}?new=1`} icon={<PlusOutlined />}>
                    Upload a guideline
                  </LinkButton>
                ) : undefined
              }
            />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={greeting()}
        description={`Here's what needs your attention at ${company?.name ?? 'your company'}.`}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <Card
            title={
              <span className="flex items-center gap-2">
                Needs your acknowledgment
                {summary && summary.pending > 0 && <Tag color="red">{summary.pending}</Tag>}
              </span>
            }
            extra={
              summary && summary.pending > 5 ? (
                <Link to={`${PATHS.guidelines}?filter=needs-ack`}>
                  View all <RightOutlined />
                </Link>
              ) : null
            }
            styles={{ body: { paddingTop: 0, paddingBottom: 0 } }}
          >
            <List
              loading={pendingLoading}
              dataSource={pending?.items ?? []}
              locale={{
                emptyText: (
                  <EmptyState
                    icon={<CheckOutlined />}
                    message="You're all caught up"
                    description="You've acknowledged every guideline shared with you."
                  />
                ),
              }}
              renderItem={(guideline) => (
                <GuidelineRow
                  guideline={guideline}
                  showChange
                  action={
                    <LinkButton
                      to={PATHS.guideline(guideline.id)}
                      size="small"
                      key="review"
                      aria-label={`Review & acknowledge ${guideline.title}`}
                    >
                      Review &amp; acknowledge
                    </LinkButton>
                  }
                />
              )}
            />
          </Card>

          <Card
            title="Recently updated"
            extra={
              <Link to={PATHS.guidelines}>
                All guidelines <RightOutlined />
              </Link>
            }
            styles={{ body: { paddingTop: 0, paddingBottom: 0 } }}
          >
            <List
              loading={recentLoading}
              dataSource={recent?.items ?? []}
              renderItem={(guideline) => (
                <GuidelineRow
                  guideline={guideline}
                  action={
                    guideline.acknowledgedAt ? (
                      <Tag color="green" icon={<CheckOutlined />} key="status">
                        Acknowledged
                      </Tag>
                    ) : (
                      <Tag color="orange" key="status">
                        Pending
                      </Tag>
                    )
                  }
                />
              )}
            />
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card title="Your status">
            {summaryLoading || !summary ? (
              <Skeleton active paragraph={{ rows: 2 }} />
            ) : (
              <div className="flex items-center gap-5">
                <Progress
                  type="circle"
                  aria-label={`${percent}% of guidelines acknowledged`}
                  percent={percent}
                  size={96}
                  strokeColor="#00a870"
                  format={(value) => (
                    <span className="text-lg font-bold">
                      {value}%
                      <span className="block text-[11px] font-normal text-gray-600">
                        up to date
                      </span>
                    </span>
                  )}
                />
                <ul className="m-0 list-none space-y-1.5 p-0 text-[13px]">
                  <li>
                    <Typography.Text strong>{summary.acknowledged}</Typography.Text> acknowledged
                  </li>
                  <li>
                    <Typography.Text strong>{summary.pending}</Typography.Text> awaiting you
                  </li>
                  <li>
                    <Typography.Text type="secondary">
                      {summary.total} guidelines in total
                    </Typography.Text>
                  </li>
                </ul>
              </div>
            )}
          </Card>

          {isAdmin && summary && (
            <Card title="Admin">
              <ul className="m-0 list-none space-y-3 p-0">
                <li className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <ClockCircleOutlined
                      className={summary.reviewOverdue > 0 ? 'text-red-600' : 'text-gray-500'}
                    />
                    {summary.reviewOverdue}{' '}
                    {summary.reviewOverdue === 1 ? 'guideline needs' : 'guidelines need'} review
                  </span>
                  {summary.reviewOverdue > 0 && (
                    <Link to={`${PATHS.guidelines}?view=overdue`}>Review</Link>
                  )}
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <TeamOutlined className="text-gray-500" /> Bring in your team
                  </span>
                  <Link to={`${PATHS.team}?invite=1`}>Invite</Link>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <PlusOutlined className="text-gray-500" /> Share a new policy
                  </span>
                  <Link to={`${PATHS.guidelines}?new=1`}>Upload</Link>
                </li>
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

import { Card, DatePicker, Select, Table, Tag, Typography, type TableColumnsType } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuditLogs, useCompanyUsers } from '../api/queries';
import { usePageTitle } from '../layout/pageTitleContext';
import { useIsMobile } from '../layout/useIsMobile';
import { activityTypeLabel, describeActivity } from '../lib/activity';
import type { ActivityType, AuditLogEntry } from '../types';
import { Button, EmptyState, PageHeader, RelativeTime, UserAvatar } from '../ui';

const DEFAULT_PAGE_SIZE = 20;

const TYPE_OPTIONS: Array<{ value: ActivityType; label: string }> = [
  { value: 'guidelines', label: 'Guidelines' },
  { value: 'team', label: 'Team changes' },
  { value: 'company', label: 'Company settings' },
  { value: 'signins', label: 'Sign-ins' },
  { value: 'profile', label: 'Profile changes' },
];

function ActivitySentence({ entry }: { entry: AuditLogEntry }) {
  const { actor, verb, target } = describeActivity(entry);
  return (
    <span>
      <Typography.Text strong>{actor}</Typography.Text> {verb}{' '}
      {target && (target.href ? (
        // Underlined: inside a sentence, colour alone doesn't distinguish a link (WCAG 1.4.1).
        <Link to={target.href} className="underline">
          {target.label}
        </Link>
      ) : <Typography.Text>{target.label}</Typography.Text>)}
    </span>
  );
}

export function AuditLogPage() {
  usePageTitle('Activity');
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const { data: users } = useCompanyUsers();

  const type = (TYPE_OPTIONS.find((o) => o.value === params.get('type'))?.value ?? undefined) as ActivityType | undefined;
  const userId = Number(params.get('user')) || undefined;
  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);

  const { data, isLoading, isFetching } = useAuditLogs({
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    type,
    userId,
    // Dates in the URL are whole days (YYYY-MM-DD); the API takes an inclusive start and exclusive end.
    from: from ? dayjs(from).startOf('day').toISOString() : undefined,
    to: to ? dayjs(to).add(1, 'day').startOf('day').toISOString() : undefined,
  });

  function updateParams(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  }

  const hasFilters = Boolean(type || userId || from || to);

  const columns: TableColumnsType<AuditLogEntry> = [
    {
      title: 'When',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 150,
      render: (createdAt: string) => <RelativeTime value={createdAt} />,
    },
    {
      title: 'Activity',
      key: 'activity',
      render: (_, entry) => (
        <span className="flex items-center gap-2">
          {entry.userEmail ? <UserAvatar email={entry.userEmail} /> : null}
          <ActivitySentence entry={entry} />
        </span>
      ),
    },
    {
      title: 'Type',
      dataIndex: 'action',
      key: 'type',
      width: 130,
      render: (action: string) => <Tag>{activityTypeLabel(action)}</Tag>,
    },
  ];

  const range: [Dayjs, Dayjs] | null = from && to ? [dayjs(from), dayjs(to)] : null;

  return (
    <div>
      <PageHeader title="Activity" description="Everything that happened in your company workspace." />
      <Card styles={{ body: { padding: 0 } }} className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-0 border-b border-solid border-gray-100 p-3">
          <Select
            allowClear
            placeholder="All activity"
            aria-label="Filter by activity type"
            value={type}
            onChange={(value) => updateParams({ type: value })}
            options={TYPE_OPTIONS}
            className={isMobile ? 'w-full' : 'w-48'}
          />
          <Select
            allowClear
            showSearch
            placeholder="Anyone"
            aria-label="Filter by person"
            value={userId}
            onChange={(value) => updateParams({ user: value ? String(value) : undefined })}
            options={(users?.items ?? []).map((u) => ({ value: u.id, label: u.email }))}
            optionFilterProp="label"
            className={isMobile ? 'w-full' : 'w-60'}
          />
          <DatePicker.RangePicker
            value={range}
            onChange={(dates) =>
              updateParams({
                from: dates?.[0]?.format('YYYY-MM-DD'),
                to: dates?.[1]?.format('YYYY-MM-DD'),
              })
            }
            aria-label="Filter by date range"
            className={isMobile ? 'w-full' : ''}
          />
          {hasFilters && (
            <Button type="link" onClick={() => setParams(new URLSearchParams())}>
              Clear filters
            </Button>
          )}
        </div>
        <Table
          rowKey="id"
          columns={isMobile ? columns.filter((c) => c.key !== 'type') : columns}
          dataSource={data?.items ?? []}
          loading={isLoading || (isFetching && !data)}
          pagination={{
            current: page,
            pageSize: DEFAULT_PAGE_SIZE,
            total: data?.total ?? 0,
            onChange: (next) => updateParams({ page: next === 1 ? undefined : String(next) }),
            showSizeChanger: false,
            hideOnSinglePage: true,
          }}
          locale={{
            emptyText: (
              <EmptyState
                message={hasFilters ? 'No activity matches these filters' : 'No activity yet'}
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}

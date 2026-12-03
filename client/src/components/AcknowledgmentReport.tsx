import { useState } from 'react';
import { List, Progress, Segmented, Tag, Typography, message } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import { useGuidelineAcknowledgments } from '../api/queries';
import { formatDate } from '../lib/format';
import type { Guideline } from '../types';
import { Button, EmptyState, UserAvatar } from '../ui';

type Filter = 'all' | 'pending' | 'acknowledged';

/** Who has and hasn't acknowledged the current version (admins). */
export function AcknowledgmentReport({ guideline }: { guideline: Guideline }) {
  const { data: rows = [], isLoading } = useGuidelineAcknowledgments(guideline.id);
  const [filter, setFilter] = useState<Filter>('all');

  const acknowledged = rows.filter((row) => row.acknowledgedAt);
  const pending = rows.filter((row) => !row.acknowledgedAt);
  const visible = filter === 'all' ? rows : filter === 'pending' ? pending : acknowledged;
  const percent = rows.length ? Math.round((acknowledged.length / rows.length) * 100) : 0;

  async function copyPendingEmails() {
    try {
      await navigator.clipboard.writeText(pending.map((row) => row.email).join(', '));
      message.success(`Copied ${pending.length} email address${pending.length === 1 ? '' : 'es'}`);
    } catch {
      message.error('Could not copy to the clipboard');
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="min-w-[220px] flex-1">
          <Typography.Text strong>
            {acknowledged.length} of {rows.length} acknowledged v{guideline.version}
          </Typography.Text>
          <Progress
            percent={percent}
            aria-label={`${percent}% acknowledged`}
            strokeColor={percent >= 80 ? '#00a870' : '#fa8c16'}
          />
        </div>
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${rows.length})` },
            { value: 'pending', label: `Pending (${pending.length})` },
            { value: 'acknowledged', label: `Acknowledged (${acknowledged.length})` },
          ]}
        />
        <Button
          type="default"
          icon={<CopyOutlined />}
          disabled={pending.length === 0}
          onClick={copyPendingEmails}
        >
          Copy pending emails
        </Button>
      </div>
      <List
        loading={isLoading}
        dataSource={visible}
        locale={{ emptyText: <EmptyState message="No one here" /> }}
        renderItem={(row) => (
          <List.Item>
            <List.Item.Meta
              avatar={<UserAvatar email={row.email} size="default" />}
              title={row.email}
            />
            {row.acknowledgedAt ? (
              <Tag color="green">Acknowledged {formatDate(row.acknowledgedAt)}</Tag>
            ) : (
              <Tag color="orange">Pending</Tag>
            )}
          </List.Item>
        )}
      />
    </div>
  );
}

import { useState } from 'react';
import { Card, Select, Table, Tag, Typography } from 'antd';
import { EyeOutlined } from '@ant-design/icons';
import { useAccessPreview, useCompanyUsers } from '../../api/queries';
import { personName } from '../../lib/format';
import type { AccessPreview, CategoryAccessLevel } from '../../types';
import { AccessPreviewSummary } from '../team/AccessPreviewSummary';

const LEVEL: Record<CategoryAccessLevel, { label: string; color?: string }> = {
  everyone: { label: 'Everyone' },
  group: { label: 'Via group', color: 'purple' },
  admin: { label: 'As Admin', color: 'gold' },
  hidden: { label: 'Hidden', color: 'red' },
};

/** "Preview access as…" (mock 09 stretch goal): what one person can see and edit, category by category. */
export function AccessPreviewCard() {
  const { data: people } = useCompanyUsers();
  const [userId, setUserId] = useState<number | null>(null);
  const { data: preview } = useAccessPreview(userId ? { userId } : null);

  return (
    <Card
      size="small"
      title={
        <span>
          <EyeOutlined aria-hidden="true" /> Preview access as…
        </span>
      }
    >
      <Select
        aria-label="Person to preview"
        showSearch
        className="w-full"
        placeholder="Choose a person"
        optionFilterProp="label"
        value={userId ?? undefined}
        onChange={setUserId}
        options={(people?.items ?? []).map((p) => ({
          value: p.id,
          label: `${personName(p)} (${p.role})`,
        }))}
      />
      {preview && userId && (
        <div className="mt-3">
          <AccessPreviewSummary
            preview={preview}
            lead={`${preview.person ? personName(preview.person) : 'They'} can see`}
          />
          <Table<AccessPreview['categories'][number]>
            className="mt-3"
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={preview.categories}
            columns={[
              { title: 'Category', dataIndex: 'name' },
              {
                title: 'Sees',
                key: 'access',
                render: (_, c) => (
                  <Tag color={LEVEL[c.access].color}>
                    {LEVEL[c.access].label}
                    {c.via.length ? `: ${c.via.join(', ')}` : ''}
                  </Tag>
                ),
              },
              {
                title: 'Edits',
                key: 'edit',
                width: 70,
                render: (_, c) =>
                  c.canEdit ? 'Yes' : <Typography.Text type="secondary">No</Typography.Text>,
              },
            ]}
          />
        </div>
      )}
    </Card>
  );
}

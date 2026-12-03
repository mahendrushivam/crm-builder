import { useState } from 'react';
import { Card, Table, Tag, Typography, type TableColumnsType } from 'antd';
import {
  EditOutlined,
  FolderOutlined,
  GlobalOutlined,
  LockOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useCategories, useGroups, useInvalidateTeam } from '../../api/queries';
import type { Category, GroupRef } from '../../types';
import { Button } from '../../ui';
import { CategoryAccessModal } from './CategoryAccessModal';

function Groups({
  groups,
  icon,
  color,
  empty,
}: {
  groups: GroupRef[];
  icon: React.ReactNode;
  color: string;
  empty: string;
}) {
  if (!groups.length) return <Typography.Text type="secondary">{empty}</Typography.Text>;
  return (
    <span className="flex flex-wrap gap-1">
      {groups.map((g) => (
        <Tag key={g.id} icon={icon} color={color} className="!mr-0">
          {g.name}
        </Tag>
      ))}
    </span>
  );
}

/** Category access (mock 09): who sees each category and whose Editors edit it. */
export function CategoryAccessCard() {
  const { data: categories = [], isLoading } = useCategories();
  const { data: groups = [] } = useGroups();
  const invalidate = useInvalidateTeam();
  const [editing, setEditing] = useState<Category | null>(null);

  const columns: TableColumnsType<Category> = [
    {
      title: 'Category',
      key: 'name',
      render: (_, c) => (
        <span className="flex items-center gap-2">
          <FolderOutlined aria-hidden="true" className="text-gray-600" />
          <span className="font-semibold">{c.name}</span>
          <Typography.Text type="secondary" className="text-xs">
            {c.guidelineCount}
          </Typography.Text>
        </span>
      ),
    },
    {
      title: 'Visible to',
      key: 'visible',
      render: (_, c) =>
        c.visibility === 'everyone' ? (
          <Tag icon={<GlobalOutlined />}>Everyone</Tag>
        ) : (
          <Groups
            groups={c.accessGroups ?? []}
            icon={<LockOutlined />}
            color="purple"
            empty="Admins only"
          />
        ),
    },
    {
      title: 'Edited by',
      key: 'editors',
      render: (_, c) => (
        <Groups
          groups={c.editorGroups ?? []}
          icon={<TeamOutlined />}
          color="blue"
          empty="Admins only"
        />
      ),
    },
    {
      title: <span className="sr-only">Actions</span>,
      key: 'actions',
      width: 60,
      align: 'right',
      render: (_, c) => (
        <Button
          size="small"
          type="text"
          icon={<EditOutlined />}
          aria-label={`Change access to ${c.name}`}
          onClick={() => setEditing(c)}
        />
      ),
    },
  ];

  return (
    <Card size="small" title="Category access">
      <Table<Category>
        size="small"
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={categories}
        pagination={false}
        scroll={{ x: 480 }}
      />
      <Typography.Paragraph type="secondary" className="!mb-0 !mt-3 text-[13px]">
        Admins always see every category. A restricted category is <strong>hidden entirely</strong>{' '}
        from people outside its groups: it doesn't appear in lists, search, counts or direct links.
        Editors change guidelines only in categories whose <strong>Edited by</strong> group they
        belong to; membership also grants visibility.
      </Typography.Paragraph>
      <CategoryAccessModal
        category={editing}
        groups={groups}
        onClose={() => setEditing(null)}
        onSaved={invalidate}
      />
    </Card>
  );
}

import { Alert, Card, List, Skeleton, Tag, Typography } from 'antd';
import { EditOutlined, GlobalOutlined, LockOutlined, TeamOutlined } from '@ant-design/icons';
import { useGuidelineAccess } from '../api/queries';
import { useCan } from '../auth/usePermission';
import { PATHS } from '../layout/navigation';
import { personName } from '../lib/format';
import type { GuidelineAccess } from '../types';
import { EmptyState, LinkButton, RoleBadge, UserAvatar } from '../ui';

function GroupTags({ groups, empty }: { groups: GuidelineAccess['accessGroups']; empty: string }) {
  if (groups.length === 0) return <Typography.Text type="secondary">{empty}</Typography.Text>;
  return (
    <span className="flex flex-wrap gap-1">
      {groups.map((g) => (
        <Tag key={g.id} icon={<TeamOutlined />} color="blue">
          {g.name}
        </Tag>
      ))}
    </span>
  );
}

function reasonText(person: GuidelineAccess['audience'][number]): string {
  if (person.reason === 'admin') return 'Admin (sees everything)';
  if (person.reason === 'everyone') return 'Everyone can see this category';
  return `Via ${person.via.join(', ')}`;
}

/** Access tab: who can see and edit this guideline, and why (M5). */
export function GuidelineAccessPanel({ guidelineId }: { guidelineId: number }) {
  const can = useCan();
  const { data, isLoading, error } = useGuidelineAccess(guidelineId);

  if (isLoading) return <Skeleton active />;
  if (error || !data) return <EmptyState message="Could not load who has access" />;

  const restricted = data.category.visibility === 'restricted' && data.enforced !== false;
  const editors = data.audience.filter((p) => p.canEdit).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card
        size="small"
        title={`${data.audience.length} ${data.audience.length === 1 ? 'person' : 'people'} can see this guideline`}
      >
        <List
          dataSource={data.audience}
          renderItem={(person) => (
            <List.Item
              extra={
                person.canEdit ? (
                  <Tag icon={<EditOutlined />} color="green">
                    Can edit
                  </Tag>
                ) : null
              }
            >
              <List.Item.Meta
                avatar={<UserAvatar email={person.email} name={person.name} />}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {personName(person)} <RoleBadge role={person.role} />
                  </span>
                }
                description={`${person.email} · ${reasonText(person)}`}
              />
            </List.Item>
          )}
        />
      </Card>
      <div className="flex flex-col gap-4">
        <Card size="small" title={`Category: ${data.category.name}`}>
          <div className="mb-3 flex items-center gap-2">
            {restricted ? (
              <Tag icon={<LockOutlined />} color="purple">
                Restricted
              </Tag>
            ) : (
              <Tag icon={<GlobalOutlined />}>Everyone</Tag>
            )}
            <Typography.Text type="secondary" className="text-[13px]">
              {restricted
                ? 'Only the groups below (and Admins) can see it.'
                : 'Everyone in the company can see it.'}
            </Typography.Text>
          </div>
          {restricted && (
            <div className="mb-3">
              <div className="mb-1 text-[13px] font-medium">Visible to</div>
              <GroupTags groups={data.accessGroups} empty="No groups: Admins only" />
            </div>
          )}
          <div>
            <div className="mb-1 text-[13px] font-medium">Edited by</div>
            <GroupTags groups={data.editorGroups} empty="Admins only" />
          </div>
          {can('categories.manage') && (
            <LinkButton to={PATHS.access} type="default" size="small" className="mt-3">
              Change in Roles &amp; access
            </LinkButton>
          )}
        </Card>
        <Alert
          type="info"
          showIcon
          message={`${editors} ${editors === 1 ? 'person' : 'people'} can edit it`}
          description="Admins edit everything. Editors edit categories whose editor groups they belong to, and membership also lets them see the category."
        />
      </div>
    </div>
  );
}

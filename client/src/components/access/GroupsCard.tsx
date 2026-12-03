import { useState } from 'react';
import { Card, Form, Input, List, Modal, Select, Typography, message } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { createGroup, deleteGroup, updateGroup } from '../../api/groups';
import { getApiErrorMessage } from '../../api/errors';
import { useCompanyUsers, useGroups, useInvalidateTeam } from '../../api/queries';
import { personName } from '../../lib/format';
import type { Group } from '../../types';
import { Button, EmptyState } from '../../ui';

interface GroupFormValues {
  name: string;
  memberIds: number[];
}

/** Groups (e.g. Engineering, Leadership): who is in them and which categories they open or edit. */
export function GroupsCard() {
  const { data: groups = [], isLoading } = useGroups();
  const { data: people } = useCompanyUsers();
  const invalidate = useInvalidateTeam();
  const [editing, setEditing] = useState<Group | 'new' | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<GroupFormValues>();

  function open(group: Group | 'new') {
    setEditing(group);
    form.setFieldsValue(
      group === 'new'
        ? { name: '', memberIds: [] }
        : { name: group.name, memberIds: group.members.map((m) => m.id) },
    );
  }

  async function save(values: GroupFormValues) {
    setSaving(true);
    try {
      if (editing === 'new') {
        await createGroup(values.name.trim(), values.memberIds);
        message.success(`Group ${values.name.trim()} created`);
      } else if (editing) {
        await updateGroup(editing.id, { name: values.name.trim(), memberIds: values.memberIds });
        message.success('Group saved');
      }
      invalidate();
      setEditing(null);
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not save the group'));
    } finally {
      setSaving(false);
    }
  }

  function remove(group: Group) {
    const opens = group.canSee.map((c) => c.name);
    Modal.confirm({
      title: `Delete the group ${group.name}?`,
      content: opens.length
        ? `Its members lose access to: ${opens.join(', ')} (unless another group gives it to them). Restricted categories with no groups left become Admins only.`
        : 'Members keep their accounts; only the group goes.',
      okText: 'Delete group',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteGroup(group.id);
          message.success('Group deleted');
          invalidate();
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Could not delete the group'));
        }
      },
    });
  }

  const memberOptions = (people?.items ?? [])
    .filter((p) => p.status === 'active')
    .map((p) => ({ value: p.id, label: `${personName(p)} (${p.email})` }));

  return (
    <Card
      id="groups"
      size="small"
      title="Groups"
      extra={
        <Button size="small" icon={<PlusOutlined />} onClick={() => open('new')}>
          New group
        </Button>
      }
    >
      <List<Group>
        loading={isLoading}
        dataSource={groups}
        locale={{
          emptyText: (
            <EmptyState
              message="No groups yet"
              description="Create groups like Engineering or Leadership, then give them access to restricted categories."
            />
          ),
        }}
        renderItem={(group) => (
          <List.Item
            actions={[
              <Button
                key="edit"
                size="small"
                type="text"
                icon={<EditOutlined />}
                aria-label={`Edit ${group.name}`}
                onClick={() => open(group)}
              />,
              <Button
                key="delete"
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label={`Delete ${group.name}`}
                onClick={() => remove(group)}
              />,
            ]}
          >
            <List.Item.Meta
              title={
                <span>
                  {group.name}{' '}
                  <Typography.Text type="secondary" className="text-xs font-normal">
                    {group.members.length} {group.members.length === 1 ? 'member' : 'members'}
                  </Typography.Text>
                </span>
              }
              description={
                <span className="text-[13px]">
                  {group.canSee.length > 0 && (
                    <>Sees: {group.canSee.map((c) => c.name).join(', ')}. </>
                  )}
                  {group.canEdit.length > 0 && (
                    <>Edits: {group.canEdit.map((c) => c.name).join(', ')}.</>
                  )}
                  {group.canSee.length === 0 &&
                    group.canEdit.length === 0 &&
                    'Not used by any category yet.'}
                </span>
              }
            />
          </List.Item>
        )}
      />
      <Modal
        open={editing !== null}
        title={editing === 'new' ? 'New group' : 'Edit group'}
        okText="Save group"
        confirmLoading={saving}
        onOk={() => form.submit()}
        onCancel={() => setEditing(null)}
        destroyOnHidden
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={save} requiredMark={false}>
          <Form.Item
            name="name"
            label="Name"
            rules={[
              { required: true, whitespace: true, message: 'Give the group a name' },
              { max: 100, message: 'At most 100 characters' },
            ]}
          >
            <Input placeholder="e.g. Leadership" />
          </Form.Item>
          <Form.Item name="memberIds" label="Members">
            <Select
              mode="multiple"
              optionFilterProp="label"
              options={memberOptions}
              placeholder="Add people"
            />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}

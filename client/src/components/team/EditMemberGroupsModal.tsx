import { useEffect, useState } from 'react';
import { Modal, Select, Typography, message } from 'antd';
import { setMemberGroups } from '../../api/users';
import { getApiErrorMessage } from '../../api/errors';
import { useGroups } from '../../api/queries';
import { personName } from '../../lib/format';
import type { TeamMember } from '../../types';

/** "Edit groups" on a member (mock 07): groups decide which restricted categories they see and edit. */
export function EditMemberGroupsModal({
  member,
  onClose,
  onSaved,
}: {
  member: TeamMember | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { data: groups = [] } = useGroups(member !== null);
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (member) setSelected(member.groups.map((g) => g.id));
  }, [member]);

  async function save() {
    if (!member) return;
    setSaving(true);
    try {
      await setMemberGroups(member.id, selected);
      message.success(`Groups updated for ${personName(member)}`);
      onSaved();
      onClose();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not update groups'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={member !== null}
      title={member ? `Groups for ${personName(member)}` : 'Groups'}
      okText="Save groups"
      onOk={save}
      confirmLoading={saving}
      onCancel={onClose}
      destroyOnHidden
    >
      <label htmlFor="member-groups" className="mb-1 block font-medium">
        Groups
      </label>
      <Select
        id="member-groups"
        mode="multiple"
        className="w-full"
        value={selected}
        onChange={setSelected}
        placeholder="No groups"
        optionFilterProp="label"
        options={groups.map((g) => ({ value: g.id, label: g.name }))}
      />
      <Typography.Paragraph type="secondary" className="!mb-0 !mt-2 text-[13px]">
        Groups open restricted categories. Editors also edit the categories whose editor groups
        they're in. Changes apply immediately.
      </Typography.Paragraph>
    </Modal>
  );
}

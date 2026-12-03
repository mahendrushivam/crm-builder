import { useEffect, useState } from 'react';
import { Alert, Modal, Radio, Select, Typography, message } from 'antd';
import { updateCategoryAccess } from '../../api/categories';
import { getApiErrorMessage } from '../../api/errors';
import type { Category, CategoryVisibility, Group } from '../../types';

/** Who can see a category, and whose Editors can edit it (mock 09). */
export function CategoryAccessModal({
  category,
  groups,
  onClose,
  onSaved,
}: {
  category: Category | null;
  groups: Group[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [visibility, setVisibility] = useState<CategoryVisibility>('everyone');
  const [accessGroupIds, setAccessGroupIds] = useState<number[]>([]);
  const [editorGroupIds, setEditorGroupIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (category) {
      setVisibility(category.visibility);
      setAccessGroupIds((category.accessGroups ?? []).map((g) => g.id));
      setEditorGroupIds((category.editorGroups ?? []).map((g) => g.id));
    }
  }, [category]);

  async function save() {
    if (!category) return;
    setSaving(true);
    try {
      await updateCategoryAccess(category.id, {
        visibility,
        accessGroupIds: visibility === 'restricted' ? accessGroupIds : [],
        editorGroupIds,
      });
      message.success(`Access to ${category.name} updated`);
      onSaved();
      onClose();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Could not update access'));
    } finally {
      setSaving(false);
    }
  }

  const options = groups.map((g) => ({ value: g.id, label: g.name }));
  const adminsOnly =
    visibility === 'restricted' && accessGroupIds.length === 0 && editorGroupIds.length === 0;

  return (
    <Modal
      open={category !== null}
      title={category ? `Access to ${category.name}` : 'Access'}
      okText="Save access"
      onOk={save}
      confirmLoading={saving}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="mb-1 font-medium" id="visibility-label">
        Who can see it
      </div>
      <Radio.Group
        aria-labelledby="visibility-label"
        value={visibility}
        onChange={(e) => setVisibility(e.target.value)}
        className="!flex flex-col gap-2"
      >
        <Radio value="everyone">Everyone in the company</Radio>
        <Radio value="restricted">Only these groups (and Admins)</Radio>
      </Radio.Group>
      {visibility === 'restricted' && (
        <Select
          aria-label="Groups that can see it"
          mode="multiple"
          className="!mt-2 w-full"
          value={accessGroupIds}
          onChange={setAccessGroupIds}
          placeholder="Choose groups"
          optionFilterProp="label"
          options={options}
        />
      )}

      <label htmlFor="editor-groups" className="mb-1 mt-5 block font-medium">
        Edited by
      </label>
      <Select
        id="editor-groups"
        mode="multiple"
        className="w-full"
        value={editorGroupIds}
        onChange={setEditorGroupIds}
        placeholder="Admins only"
        optionFilterProp="label"
        options={options}
      />
      <Typography.Paragraph type="secondary" className="!mb-0 !mt-2 text-[13px]">
        Editors in these groups can add, amend and publish guidelines here, and can see the
        category. Admins can always edit.
      </Typography.Paragraph>

      {adminsOnly && (
        <Alert
          className="!mt-4"
          type="warning"
          showIcon
          message="Only Admins will be able to see this category"
        />
      )}
      {visibility === 'restricted' && (
        <Alert
          className="!mt-4"
          type="info"
          showIcon
          message="Restricted categories are hidden entirely"
          description="People outside its groups won't see its guidelines in lists, search, counts or direct links."
        />
      )}
    </Modal>
  );
}

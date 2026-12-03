import { useState } from 'react';
import { Button, Input, List, Modal, Select, Space, Typography, message } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import {
  createCategory,
  deleteCategory,
  renameCategory,
  reorderCategories,
} from '../api/categories';
import { getApiErrorMessage } from '../api/errors';
import { useInvalidateGuidelines } from '../api/queries';
import type { Category } from '../types';

interface ManageCategoriesModalProps {
  open: boolean;
  categories: Category[];
  onClose: () => void;
}

/** Admins: add, rename, reorder and delete categories. */
export function ManageCategoriesModal({ open, categories, onClose }: ManageCategoriesModalProps) {
  const invalidate = useInvalidateGuidelines();
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [moveTo, setMoveTo] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);

  async function attempt(action: () => Promise<unknown>, success: string, failure: string) {
    setBusy(true);
    try {
      await action();
      message.success(success);
      await invalidate();
      return true;
    } catch (error) {
      message.error(getApiErrorMessage(error, failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const name = newName.trim();
    if (!name) return;
    if (await attempt(() => createCategory(name), `Added "${name}"`, 'Failed to add category'))
      setNewName('');
  }

  async function saveRename(category: Category) {
    const name = editingName.trim();
    if (!name || name === category.name) return setEditingId(null);
    if (
      await attempt(
        () => renameCategory(category.id, name),
        'Category renamed',
        'Failed to rename category',
      )
    ) {
      setEditingId(null);
    }
  }

  function move(index: number, direction: -1 | 1) {
    const ids = categories.map((c) => c.id);
    const target = index + direction;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    attempt(() => reorderCategories(ids), 'Order saved', 'Failed to reorder categories');
  }

  async function confirmDelete() {
    if (!deleting) return;
    const needsMove = deleting.guidelineCount + (deleting.archivedCount ?? 0) > 0;
    if (needsMove && !moveTo) return;
    const ok = await attempt(
      () => deleteCategory(deleting.id, needsMove ? moveTo : undefined),
      `Deleted "${deleting.name}"`,
      'Failed to delete category',
    );
    if (ok) {
      setDeleting(null);
      setMoveTo(undefined);
    }
  }

  const deletingCount = deleting ? deleting.guidelineCount + (deleting.archivedCount ?? 0) : 0;

  return (
    <>
      <Modal title="Manage categories" open={open} onCancel={onClose} footer={null} destroyOnHidden>
        <List
          dataSource={categories}
          renderItem={(category, index) => (
            <List.Item
              actions={[
                <Button
                  key="up"
                  type="text"
                  size="small"
                  icon={<ArrowUpOutlined />}
                  aria-label={`Move ${category.name} up`}
                  disabled={busy || index === 0}
                  onClick={() => move(index, -1)}
                />,
                <Button
                  key="down"
                  type="text"
                  size="small"
                  icon={<ArrowDownOutlined />}
                  aria-label={`Move ${category.name} down`}
                  disabled={busy || index === categories.length - 1}
                  onClick={() => move(index, 1)}
                />,
                <Button
                  key="rename"
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  aria-label={`Rename ${category.name}`}
                  onClick={() => {
                    setEditingId(category.id);
                    setEditingName(category.name);
                  }}
                />,
                <Button
                  key="delete"
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  aria-label={`Delete ${category.name}`}
                  disabled={categories.length === 1}
                  onClick={() => setDeleting(category)}
                />,
              ]}
            >
              {editingId === category.id ? (
                <Input
                  autoFocus
                  value={editingName}
                  aria-label="Category name"
                  maxLength={100}
                  onChange={(event) => setEditingName(event.target.value)}
                  onPressEnter={() => saveRename(category)}
                  onBlur={() => saveRename(category)}
                />
              ) : (
                <span>
                  {category.name}{' '}
                  <Typography.Text type="secondary" className="text-xs">
                    {category.guidelineCount} guideline{category.guidelineCount === 1 ? '' : 's'}
                  </Typography.Text>
                </span>
              )}
            </List.Item>
          )}
        />
        <Space.Compact className="mt-3 w-full">
          <Input
            value={newName}
            placeholder="New category name"
            aria-label="New category name"
            maxLength={100}
            onChange={(event) => setNewName(event.target.value)}
            onPressEnter={add}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={add}
            loading={busy}
            disabled={!newName.trim()}
          >
            Add
          </Button>
        </Space.Compact>
      </Modal>

      <Modal
        title={`Delete "${deleting?.name}"?`}
        open={deleting !== null}
        onCancel={() => {
          setDeleting(null);
          setMoveTo(undefined);
        }}
        onOk={confirmDelete}
        okText="Delete category"
        okButtonProps={{ danger: true, disabled: deletingCount > 0 && !moveTo, loading: busy }}
        destroyOnHidden
      >
        {deletingCount > 0 ? (
          <>
            <Typography.Paragraph>
              It contains {deletingCount} guideline{deletingCount === 1 ? '' : 's'}. Move them to:
            </Typography.Paragraph>
            <Select
              className="w-full"
              placeholder="Choose a category"
              aria-label="Move guidelines to"
              value={moveTo}
              onChange={setMoveTo}
              options={categories
                .filter((c) => c.id !== deleting?.id)
                .map((c) => ({ value: c.id, label: c.name }))}
            />
          </>
        ) : (
          <Typography.Paragraph>This category is empty.</Typography.Paragraph>
        )}
      </Modal>
    </>
  );
}

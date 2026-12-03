import { useEffect, useState } from 'react';
import { DatePicker, Form, Input, Modal, Select, message } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { updateGuideline } from '../api/guidelines';
import { getApiErrorMessage } from '../api/errors';
import { useCategories, useOwnerCandidates } from '../api/queries';
import { usePermission } from '../auth/usePermission';
import { personName } from '../lib/format';
import type { Guideline } from '../types';

interface EditGuidelineFormValues {
  title: string;
  description?: string;
  reviewDate?: Dayjs;
  categoryId?: number;
  ownerId?: number;
}

interface EditGuidelineModalProps {
  guideline: Guideline | null;
  onClose: () => void;
  onUpdated: () => void;
}

/** Guideline details (not versioned): title, description, review date, category and, for admins, owner. */
export function EditGuidelineModal({ guideline, onClose, onUpdated }: EditGuidelineModalProps) {
  const [form] = Form.useForm<EditGuidelineFormValues>();
  const [submitting, setSubmitting] = useState(false);
  const canChangeOwner = usePermission('guidelines.editAny');
  const { data: allCategories = [] } = useCategories();
  // You can move a guideline only into categories you can edit (the current one always shows).
  const categories = allCategories.filter((c) => c.canEdit || c.id === guideline?.categoryId);
  const selectedCategoryId = Form.useWatch('categoryId', form) ?? guideline?.categoryId;
  // Owners must be able to edit the (new) category.
  const { data: owners = [] } = useOwnerCandidates(
    canChangeOwner && guideline !== null,
    selectedCategoryId,
  );

  useEffect(() => {
    if (guideline) {
      form.setFieldsValue({
        title: guideline.title,
        description: guideline.description ?? '',
        reviewDate: guideline.reviewDate ? dayjs(guideline.reviewDate) : undefined,
        categoryId: guideline.categoryId,
        ownerId: guideline.ownerId,
      });
    }
  }, [guideline, form]);

  async function handleSubmit(values: EditGuidelineFormValues) {
    if (!guideline) return;

    const changes: { categoryId?: number; ownerId?: number } = {};
    if (values.categoryId && values.categoryId !== guideline.categoryId)
      changes.categoryId = values.categoryId;
    if (canChangeOwner && values.ownerId && values.ownerId !== guideline.ownerId)
      changes.ownerId = values.ownerId;

    setSubmitting(true);
    try {
      await updateGuideline(
        guideline.id,
        values.title,
        values.description ?? '',
        values.reviewDate?.toISOString(),
        changes,
      );
      message.success('Guideline updated');
      onUpdated();
      onClose();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to update guideline'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title="Edit details"
      open={guideline !== null}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Save"
      okButtonProps={{ loading: submitting }}
    >
      <Form form={form} layout="vertical" onFinish={handleSubmit} disabled={submitting}>
        <Form.Item
          name="title"
          label="Title"
          rules={[{ required: true, message: 'Title is required' }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="description" label="Description">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item name="categoryId" label="Category">
          <Select options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        </Form.Item>
        {canChangeOwner && (
          <Form.Item
            name="ownerId"
            label="Owner"
            extra="The person accountable for keeping this guideline up to date. Admins, or Editors who can edit this category."
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={owners.map((o) => ({
                value: o.id,
                label: `${personName(o)} (${o.email})`,
              }))}
            />
          </Form.Item>
        )}
        <Form.Item name="reviewDate" label="Review date">
          <DatePicker className="w-full" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

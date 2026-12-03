import { useRef, useState } from 'react';
import { DatePicker, Form, Input, Select, Upload, message, type UploadFile } from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import { uploadGuideline } from '../api/guidelines';
import { getApiErrorMessage } from '../api/errors';
import { ALLOWED_UPLOAD_ACCEPT, ALLOWED_UPLOAD_HINT } from '../api/uploadTypes';
import { useCategories } from '../api/queries';
import type { Guideline } from '../types';
import { Button } from '../ui';

interface UploadFormValues {
  title: string;
  description?: string;
  reviewDate?: Dayjs;
  categoryId?: number;
}

interface UploadGuidelineFormProps {
  onUploaded: (guideline: Guideline) => void;
  onCancel?: () => void;
  /** Pre-selected category (e.g. the one being browsed). Defaults to the first category. */
  defaultCategoryId?: number;
}

export function UploadGuidelineForm({ onUploaded, onCancel, defaultCategoryId }: UploadGuidelineFormProps) {
  const [form] = Form.useForm<UploadFormValues>();
  const { data: allCategories = [] } = useCategories();
  // Only categories you can add to (M5: Editors edit where they're in an editor group).
  const categories = allCategories.filter((c) => c.canEdit);
  const initialCategoryId = categories.some((c) => c.id === defaultCategoryId) ? defaultCategoryId : categories[0]?.id;
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<'publish' | 'draft' | null>(null);
  // Which button submitted the form.
  const publishRef = useRef(true);

  async function handleSubmit(values: UploadFormValues) {
    const file = fileList[0]?.originFileObj;
    if (!file) {
      setFileError('Please select a file to upload');
      return;
    }

    const publish = publishRef.current;
    setSubmitting(publish ? 'publish' : 'draft');
    try {
      const args = [
        values.title,
        values.description ?? '',
        file,
        values.reviewDate?.toISOString(),
        values.categoryId ?? initialCategoryId,
      ] as const;
      const guideline = publish
        ? await uploadGuideline(...args)
        : await uploadGuideline(...args, { publish: false });
      message.success(publish ? 'Guideline published' : 'Draft saved. Only people who can edit it can see it.');
      form.resetFields();
      setFileList([]);
      onUploaded(guideline);
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to upload guideline'));
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <Form form={form} layout="vertical" onFinish={handleSubmit} disabled={submitting !== null} requiredMark="optional">
      <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Title is required' }]}>
        <Input placeholder="e.g. Data Protection Policy" />
      </Form.Item>
      <Form.Item name="description" label="Description">
        <Input.TextArea rows={3} placeholder="What is this guideline about?" />
      </Form.Item>
      {categories.length > 0 && (
        <Form.Item name="categoryId" label="Category" initialValue={initialCategoryId}>
          <Select
            options={categories.map((c) => ({
              value: c.id,
              label: c.visibility === 'restricted' ? `${c.name} (restricted)` : c.name,
            }))}
          />
        </Form.Item>
      )}
      <Form.Item name="reviewDate" label="Review date" extra="You'll see a reminder when it's due.">
        <DatePicker className="w-full" />
      </Form.Item>
      <Form.Item
        label="File"
        required
        validateStatus={fileError ? 'error' : undefined}
        help={fileError ?? ALLOWED_UPLOAD_HINT}
      >
        <Upload.Dragger
          accept={ALLOWED_UPLOAD_ACCEPT}
          fileList={fileList}
          beforeUpload={() => false}
          onChange={({ fileList: newList }) => {
            setFileList(newList.slice(-1));
            setFileError(null);
          }}
          maxCount={1}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">Click or drag a file here</p>
        </Upload.Dragger>
      </Form.Item>
      <div className="mt-6 flex justify-end gap-2">
        {onCancel && (
          <Button type="default" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          type="default"
          htmlType="submit"
          loading={submitting === 'draft'}
          onClick={() => {
            publishRef.current = false;
          }}
        >
          Save as draft
        </Button>
        <Button
          type="primary"
          htmlType="submit"
          loading={submitting === 'publish'}
          onClick={() => {
            publishRef.current = true;
          }}
        >
          Publish
        </Button>
      </div>
    </Form>
  );
}

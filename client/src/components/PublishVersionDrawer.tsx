import { useEffect, useState } from 'react';
import {
  Alert,
  DatePicker,
  Drawer,
  Form,
  Input,
  Radio,
  Space,
  Switch,
  Typography,
  Upload,
  message,
  type UploadFile,
} from 'antd';
import { InboxOutlined, LockOutlined, PaperClipOutlined } from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import { publishDraft, saveDraft, type DraftInput } from '../api/guidelines';
import { useGuidelineVersions, useInvalidateGuidelines } from '../api/queries';
import { ALLOWED_UPLOAD_ACCEPT, ALLOWED_UPLOAD_HINT } from '../api/uploadTypes';
import { useIsMobile } from '../layout/useIsMobile';
import { formatDate } from '../lib/format';
import type { Guideline } from '../types';
import { Button } from '../ui';

interface FormValues {
  changeSummary?: string;
  changeType: 'minor' | 'material';
  ackDueDate?: Dayjs;
  title?: string;
  notify: boolean;
}

interface PublishVersionDrawerProps {
  guideline: Guideline | null;
  open: boolean;
  onClose: () => void;
}

/**
 * "New version" (mock 06): upload a file, say what changed and whether it's a minor or material
 * change, then save it as a draft or publish it. Also used for the first publish of a draft guideline.
 */
export function PublishVersionDrawer({ guideline, open, onClose }: PublishVersionDrawerProps) {
  const [form] = Form.useForm<FormValues>();
  const invalidate = useInvalidateGuidelines();
  const isMobile = useIsMobile();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [busy, setBusy] = useState<'draft' | 'publish' | null>(null);
  const changeType = Form.useWatch('changeType', form);
  // The draft in progress, if any: its file is reused unless a new one is chosen.
  const { data: versions, isLoading: loadingVersions } = useGuidelineVersions(guideline?.id, open);
  const draft = versions?.find((v) => v.status === 'draft') ?? null;

  const firstPublish = guideline?.status === 'draft';
  const nextVersion = firstPublish ? 1 : (guideline?.version ?? 0) + 1;

  useEffect(() => {
    if (!open || loadingVersions) return;
    setFileList([]);
    setFileError(null);
    setConflict(null);
    form.setFieldsValue({
      changeSummary: draft?.changeSummary ?? '',
      changeType: draft?.changeType === 'minor' ? 'minor' : 'material',
      title: draft?.title ?? guideline?.title,
      ackDueDate: undefined,
      notify: false,
    });
  }, [open, loadingVersions, draft, guideline, form]);

  if (!guideline) return null;

  function draftInput(values: FormValues): DraftInput {
    const file = fileList[0]?.originFileObj;
    return {
      file,
      title:
        values.title?.trim() && values.title.trim() !== guideline!.title
          ? values.title.trim()
          : undefined,
      changeSummary: values.changeSummary?.trim() ?? '',
      changeType: firstPublish ? undefined : values.changeType,
    };
  }

  async function persistDraft(values: FormValues) {
    const input = draftInput(values);
    if (!draft && !input.file) {
      setFileError('Choose the file for the new version');
      return false;
    }
    await saveDraft(guideline!.id, input);
    return true;
  }

  async function handleSaveDraft() {
    const values = form.getFieldsValue();
    setBusy('draft');
    try {
      if (await persistDraft(values)) {
        message.success('Draft saved. Only people who can edit this guideline can see it.');
        await invalidate();
        onClose();
      }
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to save the draft'));
    } finally {
      setBusy(null);
    }
  }

  async function handlePublish() {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setBusy('publish');
    setConflict(null);
    try {
      if (!(await persistDraft(values))) return;
      const result = await publishDraft(guideline!.id, {
        changeSummary: values.changeSummary?.trim() || undefined,
        changeType: firstPublish ? undefined : values.changeType,
        baseVersionId: guideline!.currentVersionId,
        ackDueDate:
          values.changeType === 'material' && values.ackDueDate
            ? values.ackDueDate.endOf('day').toISOString()
            : undefined,
        notify: values.notify,
      });
      message.success(
        `Published v${result.version.versionNumber}` +
          (result.notified ? ` · ${result.notified} people notified` : ''),
      );
      await invalidate();
      onClose();
    } catch (error) {
      if (getApiErrorStatus(error) === 409) {
        setConflict(
          getApiErrorMessage(error, 'Someone published a newer version while you were editing.'),
        );
        await invalidate();
      } else {
        message.error(getApiErrorMessage(error, 'Failed to publish'));
      }
    } finally {
      setBusy(null);
    }
  }

  const title = firstPublish ? `Publish "${guideline.title}"` : `New version of ${guideline.title}`;
  const subtitle = firstPublish
    ? 'Not published yet. Only people who can edit it can see it.'
    : `Current: v${guideline.version}${guideline.publishedAt ? ` · published ${formatDate(guideline.publishedAt)}` : ''}`;

  return (
    <Drawer
      title={
        <div>
          <div>{title}</div>
          <Typography.Text type="secondary" className="text-xs font-normal">
            {subtitle}
          </Typography.Text>
        </div>
      }
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 560}
      destroyOnHidden
      footer={
        <div className="flex flex-wrap items-center gap-2">
          {!firstPublish && (
            <Typography.Text type="secondary" className="text-xs">
              <LockOutlined aria-hidden="true" /> v{guideline.version} stays live until you publish
            </Typography.Text>
          )}
          <span className="ml-auto" />
          <Button
            type="default"
            onClick={handleSaveDraft}
            loading={busy === 'draft'}
            disabled={busy !== null}
          >
            Save as draft
          </Button>
          <Button onClick={handlePublish} loading={busy === 'publish'} disabled={busy !== null}>
            Publish v{nextVersion}
          </Button>
        </div>
      }
    >
      {conflict && (
        <Alert
          type="error"
          showIcon
          className="mb-4"
          message="A newer version was published"
          description={
            <>
              {conflict} Your draft has been kept.{' '}
              <Typography.Link onClick={onClose}>Close this panel</Typography.Link> to review the
              latest version.
            </>
          }
        />
      )}
      <Form
        form={form}
        layout="vertical"
        requiredMark="optional"
        disabled={busy !== null}
        // Material is the default (decision Q6); set up front so dependent fields don't flicker in.
        initialValues={{ changeType: 'material', notify: false }}
      >
        <Form.Item
          label="File"
          required={!draft}
          validateStatus={fileError ? 'error' : undefined}
          help={fileError ?? ALLOWED_UPLOAD_HINT}
        >
          {draft && fileList.length === 0 && (
            <div className="mb-2 flex items-center gap-2 text-[13px]">
              <PaperClipOutlined aria-hidden="true" />
              <span>
                Draft file:{' '}
                <Typography.Text strong>
                  {draft.originalFilename ?? 'uploaded file'}
                </Typography.Text>
              </span>
            </div>
          )}
          <Upload.Dragger
            accept={ALLOWED_UPLOAD_ACCEPT}
            fileList={fileList}
            beforeUpload={() => false}
            onChange={({ fileList: next }) => {
              setFileList(next.slice(-1));
              setFileError(null);
            }}
            maxCount={1}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">
              {draft ? 'Replace the draft file (optional)' : 'Click or drag the new file here'}
            </p>
          </Upload.Dragger>
        </Form.Item>

        <Form.Item
          name="changeSummary"
          label="What changed?"
          extra="Shown to everyone in “What changed” and in the version history."
          rules={
            firstPublish
              ? []
              : [{ required: true, whitespace: true, message: 'Describe what changed' }]
          }
        >
          <Input.TextArea
            rows={3}
            maxLength={2000}
            placeholder="e.g. Retention of customer data reduced from 36 to 24 months"
          />
        </Form.Item>

        {!firstPublish && (
          <Form.Item name="changeType" label="Type of change" required>
            <Radio.Group className="w-full">
              <Space direction="vertical" className="w-full">
                <Radio
                  value="minor"
                  className="w-full rounded-lg border border-solid border-gray-200 p-3"
                >
                  <div className="font-semibold">Minor: wording, formatting, contact details</div>
                  <div className="text-[13px] text-gray-700">
                    Existing acknowledgments carry over. People aren’t asked to read it again.
                  </div>
                </Radio>
                <Radio
                  value="material"
                  className="w-full rounded-lg border border-solid border-gray-200 p-3"
                >
                  <div className="font-semibold">Material: the rules changed</div>
                  <div className="text-[13px] text-gray-700">
                    Everyone must acknowledge v{nextVersion} again.
                  </div>
                </Radio>
              </Space>
            </Radio.Group>
          </Form.Item>
        )}

        {(firstPublish || changeType === 'material') && (
          <Form.Item
            name="ackDueDate"
            label="Acknowledge by"
            extra="Optional deadline shown to everyone who needs to read it."
          >
            <DatePicker className="w-full" disabledDate={(d) => d.isBefore(new Date(), 'day')} />
          </Form.Item>
        )}

        <Form.Item name="title" label="Title">
          <Input maxLength={255} />
        </Form.Item>

        {(firstPublish || changeType === 'material') && (
          <Form.Item
            name="notify"
            label="Notify people"
            valuePropName="checked"
            extra="Email everyone who can see this guideline when you publish."
          >
            <Switch />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  );
}

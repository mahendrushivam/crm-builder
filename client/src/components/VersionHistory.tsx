import { useState } from 'react';
import { Card, Modal, Progress, Select, Tag, Timeline, Typography, message } from 'antd';
import {
  DeleteOutlined,
  DiffOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  InfoCircleOutlined,
  RollbackOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { getApiErrorMessage, getApiErrorStatus } from '../api/errors';
import {
  discardDraft,
  downloadGuidelineVersionUrl,
  previewGuidelineVersionUrl,
  restoreVersion,
} from '../api/guidelines';
import { useGuidelineVersions, useInvalidateGuidelines } from '../api/queries';
import { PATHS } from '../layout/navigation';
import { displayNameFromEmail, formatDateTime, formatFileSize, isPreviewable } from '../lib/format';
import type { Guideline, GuidelineVersion } from '../types';
import { Button } from '../ui';
import { ChangeTypeTag } from './ChangeTypeTag';

interface VersionHistoryProps {
  guideline: Guideline;
  memberCount: number | null;
  /** Opens the publish drawer for the current draft. */
  onContinueDraft: () => void;
}

const compareUrl = PATHS.compare;

function VersionCard({
  guideline,
  version,
  current,
  memberCount,
  canEdit,
  onContinueDraft,
  onDiscard,
  onRestore,
}: {
  guideline: Guideline;
  version: GuidelineVersion;
  current: GuidelineVersion | undefined;
  memberCount: number | null;
  canEdit: boolean;
  onContinueDraft: () => void;
  onDiscard: () => void;
  onRestore: (version: GuidelineVersion) => void;
}) {
  const navigate = useNavigate();
  const isDraft = version.status === 'draft';
  const isCurrent = version.status === 'published';
  const label = isDraft ? 'Draft' : `v${version.versionNumber}`;
  const nextNumber = guideline.status === 'draft' ? 1 : guideline.version + 1;

  const border = isDraft
    ? 'border-dashed border-[#ffc069] bg-[#fffcf5]'
    : isCurrent
      ? 'border-solid border-[#a6e9c9] shadow-[0_0_0_3px_rgba(0,168,112,0.07)]'
      : 'border-solid border-gray-200';

  return (
    <div className={`rounded-xl border bg-white p-4 ${border}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Typography.Text strong className="text-[15px]">
            {label}
          </Typography.Text>
          {isDraft && <Tag color="orange">becomes v{nextNumber} on publish</Tag>}
          {isCurrent && <Tag color="green">Published · current</Tag>}
          {version.status === 'superseded' && <Tag>Superseded</Tag>}
          {!isDraft && <ChangeTypeTag changeType={version.changeType} />}
          <Typography.Text type="secondary" className="text-[13px]">
            {isDraft
              ? `${displayNameFromEmail(version.createdByEmail)} · saved ${formatDateTime(version.updatedAt)} · hidden from readers`
              : `${displayNameFromEmail(version.publishedByEmail ?? version.createdByEmail)} · ${formatDateTime(version.publishedAt ?? version.createdAt)}`}
          </Typography.Text>
        </div>
        <div className="flex flex-wrap gap-1">
          {isPreviewable(version.mimeType) && (
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined />}
              href={previewGuidelineVersionUrl(guideline.id, version.id)}
              target="_blank"
              aria-label={`Preview ${label}`}
            >
              Preview
            </Button>
          )}
          <Button
            type="text"
            size="small"
            icon={<DownloadOutlined />}
            href={downloadGuidelineVersionUrl(guideline.id, version.id)}
            aria-label={`Download ${label}`}
          >
            Download
          </Button>
          {current && current.id !== version.id && (
            <Button
              type="text"
              size="small"
              icon={<DiffOutlined />}
              onClick={() =>
                navigate(
                  isDraft
                    ? compareUrl(guideline.id, current.id, version.id)
                    : compareUrl(guideline.id, version.id, current.id),
                )
              }
              aria-label={
                isDraft
                  ? 'Compare draft with current version'
                  : `Compare ${label} with current version`
              }
            >
              Compare
            </Button>
          )}
          {isDraft && canEdit && (
            <>
              <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={onDiscard}>
                Discard
              </Button>
              <Button size="small" icon={<EditOutlined />} onClick={onContinueDraft}>
                Continue & publish…
              </Button>
            </>
          )}
          {version.status === 'superseded' && canEdit && (
            <Button
              type="default"
              size="small"
              icon={<RollbackOutlined />}
              onClick={() => onRestore(version)}
            >
              Restore…
            </Button>
          )}
        </div>
      </div>
      {version.changeSummary && (
        <Typography.Paragraph className="!mb-0 !mt-2 text-[13.5px] text-gray-800">
          “{version.changeSummary}”
          {version.restoredFromVersionNumber ? (
            <Typography.Text type="secondary" className="ml-2 text-xs">
              (restored from v{version.restoredFromVersionNumber})
            </Typography.Text>
          ) : null}
        </Typography.Paragraph>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-700">
        <span>
          {version.originalFilename ?? 'File'} · {formatFileSize(version.fileSize)}
        </span>
        {isCurrent && version.acknowledgedCount !== null && memberCount !== null && (
          <span className="flex items-center gap-2">
            <Progress
              percent={
                memberCount ? Math.round((version.acknowledgedCount / memberCount) * 100) : 0
              }
              showInfo={false}
              size={[90, 6]}
              strokeColor="#00a870"
              className="!m-0 !w-[90px] flex-none"
              aria-label={`${version.acknowledgedCount} of ${memberCount} acknowledged this version`}
            />
            <span className="whitespace-nowrap">
              {version.acknowledgedCount}/{memberCount} acknowledged
            </span>
          </span>
        )}
        {!isCurrent && !isDraft && version.acknowledgedCount !== null && (
          <span>{version.acknowledgedCount} acknowledged this version</span>
        )}
      </div>
    </div>
  );
}

/** Timeline of every version (mock 04): draft → published → superseded, with restore and compare. */
export function VersionHistory({ guideline, memberCount, onContinueDraft }: VersionHistoryProps) {
  const { data: versions = [], isLoading } = useGuidelineVersions(guideline.id);
  const invalidate = useInvalidateGuidelines();
  const navigate = useNavigate();
  const canEdit = guideline.permissions.edit && guideline.status !== 'archived';
  const current = versions.find((v) => v.status === 'published');
  const comparable = versions.filter((v) => v.status !== 'draft' || canEdit);
  const [from, setFrom] = useState<number | undefined>();
  const [to, setTo] = useState<number | undefined>();
  const fromId = from ?? comparable.find((v) => v.status === 'superseded')?.id;
  const toId = to ?? current?.id;

  function confirmDiscard() {
    Modal.confirm({
      title:
        guideline.status === 'draft' ? 'Delete this unpublished guideline?' : 'Discard this draft?',
      content:
        guideline.status === 'draft'
          ? 'It has never been published, so discarding its draft deletes it.'
          : `v${guideline.version} stays published. The draft and its file are removed.`,
      okText: 'Discard',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await discardDraft(guideline.id);
          message.success('Draft discarded');
          await invalidate();
          if (guideline.status === 'draft') navigate(PATHS.guidelines);
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Failed to discard the draft'));
        }
      },
    });
  }

  async function restore(version: GuidelineVersion, replaceDraft = false) {
    try {
      await restoreVersion(guideline.id, version.id, replaceDraft);
      message.success(
        `v${version.versionNumber} copied into a new draft. Review it, then publish.`,
      );
      await invalidate();
    } catch (error) {
      if (getApiErrorStatus(error) === 409 && !replaceDraft) {
        Modal.confirm({
          title: 'Replace the current draft?',
          content: `A draft is already in progress. Replace it with a copy of v${version.versionNumber}?`,
          okText: 'Replace draft',
          okButtonProps: { danger: true },
          onOk: () => restore(version, true),
        });
        return;
      }
      message.error(getApiErrorMessage(error, 'Failed to restore'));
    }
  }

  function confirmRestore(version: GuidelineVersion) {
    Modal.confirm({
      title: `Restore v${version.versionNumber}?`,
      content: `A copy of v${version.versionNumber} becomes a new draft. Nothing changes for readers until you publish it as v${guideline.version + 1}.`,
      okText: 'Restore as draft',
      onOk: () => restore(version),
    });
  }

  const label = (v: GuidelineVersion) =>
    v.status === 'draft'
      ? 'Draft'
      : `v${v.versionNumber}${v.status === 'published' ? ' · current' : ''}`;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Timeline
        pending={isLoading ? 'Loading versions…' : undefined}
        items={versions.map((version) => ({
          key: version.id,
          color:
            version.status === 'draft'
              ? 'orange'
              : version.status === 'published'
                ? 'green'
                : 'gray',
          children: (
            <VersionCard
              guideline={guideline}
              version={version}
              current={current}
              memberCount={memberCount}
              canEdit={canEdit}
              onContinueDraft={onContinueDraft}
              onDiscard={confirmDiscard}
              onRestore={confirmRestore}
            />
          ),
        }))}
      />
      <div className="flex flex-col gap-4">
        {comparable.length > 1 && (
          <Card size="small" title="Compare versions">
            <label className="mb-1 block text-[13px] font-medium" htmlFor="compare-from">
              From
            </label>
            <Select
              id="compare-from"
              className="mb-3 w-full"
              value={fromId}
              onChange={setFrom}
              options={comparable.map((v) => ({ value: v.id, label: label(v) }))}
            />
            <label className="mb-1 block text-[13px] font-medium" htmlFor="compare-to">
              To
            </label>
            <Select
              id="compare-to"
              className="mb-3 w-full"
              value={toId}
              onChange={setTo}
              options={comparable.map((v) => ({ value: v.id, label: label(v) }))}
            />
            <Button
              block
              icon={<DiffOutlined />}
              disabled={!fromId || !toId || fromId === toId}
              onClick={() => fromId && toId && navigate(compareUrl(guideline.id, fromId, toId))}
            >
              Compare
            </Button>
          </Card>
        )}
        <Card
          size="small"
          title={
            <span>
              <InfoCircleOutlined aria-hidden="true" /> How versioning works
            </span>
          }
        >
          <ul className="m-0 space-y-1.5 pl-4 text-[13px] text-gray-700">
            <li>
              Published versions are <b>never changed</b>; every version stays in this history.
            </li>
            <li>
              Readers only see the <b>current published</b> version. Drafts are visible to editors
              only.
            </li>
            <li>
              <b>Minor</b> changes keep acknowledgments; <b>material</b> changes ask everyone to
              read it again.
            </li>
            <li>
              <b>Restore</b> copies an old version into a new draft, so history is never rewritten.
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

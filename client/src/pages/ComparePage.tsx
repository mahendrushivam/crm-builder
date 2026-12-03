import { Alert, Card, Empty, Segmented, Select, Skeleton, Table, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { useParams, useSearchParams } from 'react-router-dom';
import { previewGuidelineVersionUrl } from '../api/guidelines';
import { useGuideline, useGuidelineVersions, useVersionComparison } from '../api/queries';
import { usePageTitle } from '../layout/pageTitleContext';
import { PATHS } from '../layout/navigation';
import { formatDate, formatFileSize, isPreviewable } from '../lib/format';
import type { DiffLine, GuidelineVersion, VersionComparison } from '../types';
import { LinkButton } from '../ui';

type Mode = 'text' | 'side-by-side';

function versionLabel(v: Pick<GuidelineVersion, 'status' | 'versionNumber' | 'publishedAt'>) {
  if (v.status === 'draft') return 'Draft';
  return `v${v.versionNumber}${v.status === 'published' ? ' · current' : ''}${v.publishedAt ? ` · ${formatDate(v.publishedAt)}` : ''}`;
}

function renderFieldValue(field: string, value: unknown) {
  if (value === null || value === undefined || value === '')
    return <Typography.Text type="secondary">—</Typography.Text>;
  if (field === 'file') {
    const file = value as { name: string; size: number };
    return `${file.name} · ${formatFileSize(file.size)}`;
  }
  if (field === 'changeType') return String(value).replace(/^\w/, (c) => c.toUpperCase());
  return String(value);
}

function DiffLineRow({ line }: { line: DiffLine }) {
  const tone =
    line.type === 'add'
      ? 'bg-[#e8fff3] text-[#00563a]'
      : line.type === 'del'
        ? 'bg-[#fff1f0] text-[#8a0d1a]'
        : 'text-gray-800';
  const marker = line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' ';
  const label = line.type === 'add' ? 'Added' : line.type === 'del' ? 'Removed' : undefined;
  return (
    <div
      className={`flex gap-2 whitespace-pre-wrap px-3 font-mono text-[12.5px] leading-6 ${tone}`}
    >
      <span className="w-8 flex-none select-none text-right text-gray-500" aria-hidden="true">
        {line.type === 'add' ? line.newNumber : line.oldNumber}
      </span>
      <span className="w-3 flex-none select-none" aria-hidden="true">
        {marker}
      </span>
      {label && <span className="sr-only">{label}: </span>}
      <span className="min-w-0 break-words">
        {line.segments
          ? line.segments.map((segment, i) =>
              segment.changed ? (
                <mark
                  key={i}
                  className={`rounded-sm ${line.type === 'add' ? 'bg-[#a6e9c9]' : 'bg-[#ffccc7]'} text-inherit`}
                >
                  {segment.text}
                </mark>
              ) : (
                <span key={i}>{segment.text}</span>
              ),
            )
          : line.text || ' '}
      </span>
    </div>
  );
}

function TextChanges({ comparison }: { comparison: VersionComparison }) {
  const { text } = comparison;
  if (text.status === 'identical') {
    return (
      <Alert
        type="info"
        showIcon
        message="The files are identical"
        description="Only the details differ."
      />
    );
  }
  if (text.status !== 'available') {
    return (
      <Alert
        type="info"
        showIcon
        message={
          text.status === 'too_large' ? 'Too large to compare line by line' : 'No text to compare'
        }
        description="Text comparison works for PDF, Word, Markdown and text files. Use the side-by-side view instead."
      />
    );
  }
  const { diff } = text;
  if (diff.added + diff.removed === 0) {
    return (
      <Alert
        type="info"
        showIcon
        message="The text is the same"
        description="Only formatting or layout changed."
      />
    );
  }
  return (
    <Card
      size="small"
      title="Text changes"
      extra={
        <span className="text-[13px]">
          <span className="font-semibold text-[#00704a]">+{diff.added}</span>{' '}
          <span className="font-semibold text-[#b3121f]">−{diff.removed}</span> lines
        </span>
      }
      styles={{ body: { padding: '8px 0' } }}
    >
      {text.truncated && (
        <Alert
          type="warning"
          banner
          message="This document is very long; only the beginning is compared."
        />
      )}
      {diff.blocks.map((block, index) =>
        block.kind === 'skipped' ? (
          <div key={index} className="my-1 bg-gray-50 px-3 py-1 font-mono text-xs text-gray-600">
            ⋯ {block.count} unchanged line{block.count === 1 ? '' : 's'} ⋯
          </div>
        ) : (
          <div key={index}>
            {block.lines.map((line, i) => (
              <DiffLineRow key={i} line={line} />
            ))}
          </div>
        ),
      )}
    </Card>
  );
}

function SideBySide({
  guidelineId,
  comparison,
  versions,
}: {
  guidelineId: number;
  comparison: VersionComparison;
  versions: GuidelineVersion[];
}) {
  const panes = [comparison.from, comparison.to].map((v) => ({
    summary: v,
    version: versions.find((x) => x.id === v.id),
  }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {panes.map(({ summary, version }) => (
        <Card
          key={summary.id}
          size="small"
          title={versionLabel(summary)}
          styles={{ body: { padding: 0 } }}
        >
          {version && isPreviewable(version.mimeType) ? (
            <iframe
              src={previewGuidelineVersionUrl(guidelineId, summary.id)}
              title={`Preview of ${versionLabel(summary)}`}
              className="h-[65vh] w-full border-0"
            />
          ) : (
            <Empty className="py-10" description="Preview isn't available for this file type" />
          )}
        </Card>
      ))}
    </div>
  );
}

/** Compare any two versions (mock 05): details that changed, and a line-by-line text diff. */
export function ComparePage() {
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const [params, setParams] = useSearchParams();
  const from = Number(params.get('from')) || undefined;
  const to = Number(params.get('to')) || undefined;
  const mode: Mode = params.get('mode') === 'side-by-side' ? 'side-by-side' : 'text';

  const { data: guideline } = useGuideline(id);
  const { data: versions = [] } = useGuidelineVersions(id);
  const { data: comparison, isLoading, error } = useVersionComparison(id, from, to);
  usePageTitle(guideline ? `Compare · ${guideline.title}` : null);

  function update(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  }

  const options = versions.map((v) => ({ value: v.id, label: versionLabel(v) }));
  const changedFields = comparison?.fields.filter((f) => f.changed).length ?? 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <LinkButton
          to={`${PATHS.guideline(id)}?tab=versions`}
          type="text"
          icon={<ArrowLeftOutlined />}
          aria-label="Back to version history"
        />
        <div className="min-w-0">
          <Typography.Title level={1} className="!mb-0 !text-[22px] !font-semibold">
            Compare versions
          </Typography.Title>
          {guideline && <Typography.Text type="secondary">{guideline.title}</Typography.Text>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select
            aria-label="Compare from"
            className="w-52"
            value={from}
            options={options}
            onChange={(value) => update({ from: String(value) })}
          />
          <ArrowRightOutlined aria-hidden="true" className="text-gray-500" />
          <Select
            aria-label="Compare to"
            className="w-52"
            value={to}
            options={options}
            onChange={(value) => update({ to: String(value) })}
          />
          <Segmented<Mode>
            value={mode}
            onChange={(value) => update({ mode: value === 'text' ? undefined : value })}
            options={[
              { value: 'text', label: 'Text changes' },
              { value: 'side-by-side', label: 'Side by side' },
            ]}
          />
        </div>
      </div>

      {!from || !to || from === to ? (
        <Alert type="info" showIcon message="Choose two different versions to compare." />
      ) : isLoading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : error || !comparison ? (
        <Alert type="error" showIcon message="These versions couldn't be compared." />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <Card
              size="small"
              title="Details"
              extra={<Tag>{changedFields} changed</Tag>}
              styles={{ body: { padding: 0 } }}
            >
              <Table
                size="small"
                pagination={false}
                rowKey="field"
                dataSource={comparison.fields}
                columns={[
                  { title: 'Field', dataIndex: 'label', key: 'label', width: 100 },
                  {
                    title:
                      comparison.from.status === 'draft'
                        ? 'Draft'
                        : `v${comparison.from.versionNumber}`,
                    key: 'from',
                    render: (_, f) =>
                      f.changed ? (
                        <span className="rounded bg-[#fff1f0] px-1 text-[#8a0d1a]">
                          {renderFieldValue(f.field, f.from)}
                        </span>
                      ) : (
                        <Typography.Text type="secondary">
                          {renderFieldValue(f.field, f.from)}
                        </Typography.Text>
                      ),
                  },
                  {
                    title:
                      comparison.to.status === 'draft'
                        ? 'Draft'
                        : `v${comparison.to.versionNumber}`,
                    key: 'to',
                    render: (_, f) =>
                      f.changed ? (
                        <span className="rounded bg-[#e8fff3] px-1 text-[#00563a]">
                          {renderFieldValue(f.field, f.to)}
                        </span>
                      ) : (
                        <Typography.Text type="secondary">
                          {renderFieldValue(f.field, f.to)}
                        </Typography.Text>
                      ),
                  },
                ]}
              />
            </Card>
            {comparison.to.changeSummary && (
              <Card
                size="small"
                title={`What changed in ${comparison.to.status === 'draft' ? 'the draft' : `v${comparison.to.versionNumber}`}`}
              >
                <Typography.Paragraph className="!mb-0">
                  “{comparison.to.changeSummary}”
                </Typography.Paragraph>
              </Card>
            )}
            {comparison.from.id !== comparison.to.id && (
              <Typography.Link
                href={PATHS.compare(id, comparison.to.id, comparison.from.id)}
                onClick={(event) => {
                  event.preventDefault();
                  update({ from: String(comparison.to.id), to: String(comparison.from.id) });
                }}
              >
                Swap sides
              </Typography.Link>
            )}
          </div>
          {mode === 'text' ? (
            <TextChanges comparison={comparison} />
          ) : (
            <SideBySide guidelineId={id} comparison={comparison} versions={versions} />
          )}
        </div>
      )}
    </div>
  );
}

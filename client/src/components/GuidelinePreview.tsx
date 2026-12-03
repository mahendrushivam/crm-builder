import { Card, Typography } from 'antd';
import { DownloadOutlined, FileOutlined } from '@ant-design/icons';
import { downloadGuidelineUrl, previewGuidelineUrl } from '../api/guidelines';
import { fileKind, isPreviewable } from '../lib/format';
import type { Guideline } from '../types';
import { Button } from '../ui';

/**
 * Inline preview. The server decides what is safe to render inline (PDF, images, plain text,
 * sandboxed); Office files can't be rendered by browsers, so we offer a download instead.
 */
export function GuidelinePreview({ guideline }: { guideline: Guideline }) {
  const src = previewGuidelineUrl(guideline.id);

  if (!isPreviewable(guideline.mimeType)) {
    return (
      <Card className="text-center">
        <FileOutlined className="mb-3 text-4xl text-gray-500" aria-hidden="true" />
        <Typography.Paragraph strong className="!mb-1">
          Preview isn't available for this file type
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">Download the file to read it.</Typography.Paragraph>
        <Button href={downloadGuidelineUrl(guideline.id)} icon={<DownloadOutlined />}>
          Download v{guideline.version}
        </Button>
      </Card>
    );
  }

  if (fileKind(guideline.mimeType) === 'image') {
    return (
      <div className="rounded-xl bg-[#eef0f4] p-4 text-center">
        <img
          src={src}
          alt={`Preview of ${guideline.title}`}
          className="max-h-[70vh] max-w-full rounded shadow"
        />
      </div>
    );
  }

  return (
    <iframe
      // Version in the key so a new upload reloads the frame.
      key={`${guideline.id}-${guideline.version}`}
      src={src}
      title={`Preview of ${guideline.title}`}
      className="h-[70vh] w-full rounded-xl border border-solid border-gray-200 bg-white"
    />
  );
}

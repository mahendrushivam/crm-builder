import { Alert } from 'antd';
import { EyeOutlined } from '@ant-design/icons';
import type { AccessPreview } from '../../types';

const list = (items: AccessPreview['categories']) =>
  items.map((c) => `${c.name} (${c.published})`).join(', ');

/**
 * "These 3 people will be able to see 17 of 20 guidelines" with a breakdown by category
 * (mock 08). Computed by the server from the same rules that enforce access.
 */
export function AccessPreviewSummary({
  preview,
  lead,
}: {
  preview: AccessPreview;
  /** e.g. "These 3 people will be able to see" or "Priya Shah can see". */
  lead: string;
}) {
  const everyone = preview.categories.filter((c) => c.access === 'everyone');
  const viaGroup = preview.categories.filter((c) => c.access === 'group');
  const asAdmin = preview.categories.filter((c) => c.access === 'admin');
  const hidden = preview.categories.filter((c) => c.access === 'hidden');
  const editable = preview.categories.filter((c) => c.canEdit);

  const parts = [
    everyone.length ? `Everyone-visible: ${list(everyone)}` : null,
    ...[...new Set(viaGroup.flatMap((c) => c.via))].map(
      (group) => `via ${group}: ${list(viaGroup.filter((c) => c.via.includes(group)))}`,
    ),
    asAdmin.length ? `As Admins: ${list(asAdmin)}` : null,
    hidden.length ? `Hidden: ${list(hidden)}` : null,
  ].filter(Boolean);

  const editing =
    preview.role === 'viewer'
      ? null
      : preview.role === 'admin'
        ? 'They can edit every category.'
        : editable.length
          ? `They can edit: ${editable.map((c) => c.name).join(', ')}.`
          : "They can't edit any category yet: add them to a category's editor group.";

  return (
    <Alert
      type="info"
      icon={<EyeOutlined />}
      showIcon
      message={`${lead} ${preview.visibleGuidelines} of ${preview.totalGuidelines} published guideline${
        preview.totalGuidelines === 1 ? '' : 's'
      }`}
      description={
        <>
          {parts.length > 0 && <div>{parts.join(' · ')}. Unpublished drafts stay hidden.</div>}
          {editing && <div className="mt-1">{editing}</div>}
        </>
      }
    />
  );
}

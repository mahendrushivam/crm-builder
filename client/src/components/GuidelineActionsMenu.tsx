import { Button, Dropdown, type MenuProps } from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  FileSearchOutlined,
  HistoryOutlined,
  InboxOutlined,
  MoreOutlined,
  RollbackOutlined,
  TeamOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { downloadGuidelineUrl, previewGuidelineUrl } from '../api/guidelines';
import { PATHS } from '../layout/navigation';
import { isPreviewable } from '../lib/format';
import type { Guideline } from '../types';

export type GuidelineAction = 'edit' | 'uploadVersion' | 'archive' | 'unarchive' | 'delete';

interface GuidelineActionsMenuProps {
  guideline: Guideline;
  onAction: (action: GuidelineAction, guideline: Guideline) => void;
}

/**
 * The single per-row action cluster. Which items appear is decided by the server
 * (`guideline.permissions`), so the menu never offers something the API would reject.
 */
export function GuidelineActionsMenu({ guideline, onAction }: GuidelineActionsMenuProps) {
  const detail = PATHS.guideline(guideline.id);
  const { edit, archive, delete: canDelete, viewReports } = guideline.permissions;
  const archived = guideline.status === 'archived';

  const items: MenuProps['items'] = [
    { key: 'open', icon: <FileSearchOutlined />, label: <Link to={detail}>Open</Link> },
    ...(isPreviewable(guideline.mimeType)
      ? [
          {
            key: 'preview',
            icon: <EyeOutlined />,
            label: (
              <a href={previewGuidelineUrl(guideline.id)} target="_blank" rel="noreferrer">
                Preview in new tab
              </a>
            ),
          },
        ]
      : []),
    {
      key: 'download',
      icon: <DownloadOutlined />,
      label: <a href={downloadGuidelineUrl(guideline.id)}>Download (v{guideline.version})</a>,
    },
    { type: 'divider' },
    ...(edit && !archived
      ? [
          {
            key: 'uploadVersion',
            icon: <UploadOutlined />,
            label:
              guideline.status === 'draft'
                ? 'Publish…'
                : guideline.hasDraft
                  ? 'Continue draft'
                  : 'Upload new version',
          },
          { key: 'edit', icon: <EditOutlined />, label: 'Edit details' },
        ]
      : []),
    {
      key: 'history',
      icon: <HistoryOutlined />,
      label: <Link to={`${detail}?tab=versions`}>Version history</Link>,
    },
    ...(viewReports && !archived
      ? [
          {
            key: 'acks',
            icon: <TeamOutlined />,
            label: <Link to={`${detail}?tab=acknowledgments`}>Acknowledgment report</Link>,
          },
        ]
      : []),
    ...(archive || canDelete ? [{ type: 'divider' as const }] : []),
    ...(archive && guideline.status === 'published'
      ? [{ key: 'archive', icon: <InboxOutlined />, label: 'Archive…' }]
      : []),
    ...(archive && archived
      ? [{ key: 'unarchive', icon: <RollbackOutlined />, label: 'Restore' }]
      : []),
    ...(canDelete && archived
      ? [{ key: 'delete', icon: <DeleteOutlined />, label: 'Delete permanently…', danger: true }]
      : []),
  ];

  const onClick: MenuProps['onClick'] = ({ key }) => {
    if (
      key === 'edit' ||
      key === 'uploadVersion' ||
      key === 'archive' ||
      key === 'unarchive' ||
      key === 'delete'
    ) {
      onAction(key, guideline);
    }
  };

  return (
    <Dropdown menu={{ items, onClick }} trigger={['click']} placement="bottomRight">
      <Button type="text" icon={<MoreOutlined />} aria-label={`Actions for ${guideline.title}`} />
    </Dropdown>
  );
}

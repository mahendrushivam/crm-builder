import { useState, type ReactNode } from 'react';
import { Modal, message } from 'antd';
import { getApiErrorMessage } from '../api/errors';
import { deleteGuideline } from '../api/guidelines';
import {
  useArchiveGuideline,
  useInvalidateGuidelines,
  useUnarchiveGuideline,
} from '../api/queries';
import type { Guideline } from '../types';
import type { GuidelineAction } from './GuidelineActionsMenu';
import { DeleteGuidelineModal } from './DeleteGuidelineModal';
import { EditGuidelineModal } from './EditGuidelineModal';
import { PublishVersionDrawer } from './PublishVersionDrawer';

interface Options {
  /** Called after a permanent delete (e.g. to leave the detail page). */
  onDeleted?: (guideline: Guideline) => void;
}

/**
 * Shared handling for guideline actions (list rows and the detail page): opens the right modal or
 * confirmation, calls the API and refreshes cached data. Render `modals` somewhere in the page.
 */
export function useGuidelineActions({ onDeleted }: Options = {}): {
  run: (action: GuidelineAction, guideline: Guideline) => void;
  modals: ReactNode;
} {
  const invalidate = useInvalidateGuidelines();
  const archive = useArchiveGuideline();
  const unarchive = useUnarchiveGuideline();
  const [editing, setEditing] = useState<Guideline | null>(null);
  const [uploadingVersion, setUploadingVersion] = useState<Guideline | null>(null);
  const [deleting, setDeleting] = useState<Guideline | null>(null);

  function run(action: GuidelineAction, guideline: Guideline) {
    switch (action) {
      case 'edit':
        setEditing(guideline);
        break;
      case 'uploadVersion':
        setUploadingVersion(guideline);
        break;
      case 'archive':
        Modal.confirm({
          title: `Archive "${guideline.title}"?`,
          content:
            'It disappears from everyone’s lists and can no longer be acknowledged. Admins can restore it from Archived at any time.',
          okText: 'Archive',
          onOk: async () => {
            try {
              await archive.mutateAsync(guideline.id);
              message.success('Guideline archived');
            } catch (error) {
              message.error(getApiErrorMessage(error, 'Failed to archive guideline'));
            }
          },
        });
        break;
      case 'unarchive':
        unarchive
          .mutateAsync(guideline.id)
          .then(() => message.success('Guideline restored'))
          .catch((error) =>
            message.error(getApiErrorMessage(error, 'Failed to restore guideline')),
          );
        break;
      case 'delete':
        setDeleting(guideline);
        break;
    }
  }

  async function confirmDelete(guideline: Guideline) {
    try {
      await deleteGuideline(guideline.id);
      message.success('Guideline deleted');
      setDeleting(null);
      await invalidate();
      onDeleted?.(guideline);
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Failed to delete guideline'));
    }
  }

  const modals = (
    <>
      <EditGuidelineModal
        guideline={editing}
        onClose={() => setEditing(null)}
        onUpdated={invalidate}
      />
      <PublishVersionDrawer
        guideline={uploadingVersion}
        open={uploadingVersion !== null}
        onClose={() => setUploadingVersion(null)}
      />
      <DeleteGuidelineModal
        guideline={deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={confirmDelete}
      />
    </>
  );

  return { run, modals };
}

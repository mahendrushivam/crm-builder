import { Drawer } from 'antd';
import type { Guideline } from '../types';
import { useIsMobile } from '../layout/useIsMobile';
import { UploadGuidelineForm } from './UploadGuidelineForm';

interface UploadGuidelineDrawerProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (guideline: Guideline) => void;
  defaultCategoryId?: number;
}

export function UploadGuidelineDrawer({
  open,
  onClose,
  onUploaded,
  defaultCategoryId,
}: UploadGuidelineDrawerProps) {
  const isMobile = useIsMobile();
  return (
    <Drawer
      title="New guideline"
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 520}
      destroyOnHidden
    >
      <UploadGuidelineForm
        onUploaded={onUploaded}
        onCancel={onClose}
        defaultCategoryId={defaultCategoryId}
      />
    </Drawer>
  );
}

import { useState } from 'react';
import { Alert, Input, Modal, Typography } from 'antd';
import type { Guideline } from '../types';

interface DeleteGuidelineModalProps {
  guideline: Guideline | null;
  onCancel: () => void;
  onConfirm: (guideline: Guideline) => Promise<void>;
}

/** Permanent deletion needs the title typed back: it removes every version and acknowledgment. */
export function DeleteGuidelineModal({
  guideline,
  onCancel,
  onConfirm,
}: DeleteGuidelineModalProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = guideline !== null && typed.trim() === guideline.title.trim();

  async function handleOk() {
    if (!guideline || !matches) return;
    setBusy(true);
    try {
      await onConfirm(guideline);
      setTyped('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Delete permanently?"
      open={guideline !== null}
      onCancel={() => {
        setTyped('');
        onCancel();
      }}
      onOk={handleOk}
      okText="Delete permanently"
      okButtonProps={{ danger: true, disabled: !matches, loading: busy }}
      destroyOnHidden
    >
      <Alert
        type="error"
        showIcon
        className="mb-4"
        message="This can't be undone"
        description="The guideline, every version and the full acknowledgment history will be deleted."
      />
      <Typography.Paragraph>
        Type <Typography.Text strong>{guideline?.title}</Typography.Text> to confirm.
      </Typography.Paragraph>
      <Input
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        aria-label="Type the guideline title to confirm"
        onPressEnter={handleOk}
        autoFocus
      />
    </Modal>
  );
}

import { useState } from 'react';
import { Alert, Input, Space, Typography } from 'antd';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { Button } from '../../ui';
import { ROLE_LABELS } from '../../lib/format';
import type { Role } from '../../types';

/** Shows a freshly created invite link with a copy button. */
export function InviteLinkResult({
  email,
  role,
  url,
}: {
  email: string;
  role?: Role;
  url: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access can be blocked (e.g. plain http); the link stays selectable below.
      setCopied(false);
    }
  }

  return (
    <div>
      <Alert
        type="success"
        showIcon
        className="mb-3"
        message={`Invite link for ${email}${role ? ` (${ROLE_LABELS[role]})` : ''}`}
        description="It works once and expires in 7 days. Anyone with the link can join with this role, so only share it with them."
      />
      <Space.Compact className="w-full">
        <Input readOnly value={url} aria-label="Invite link" onFocus={(e) => e.target.select()} />
        <Button type="default" icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Space.Compact>
      <Typography.Paragraph type="secondary" className="!mb-0 !mt-2 text-[13px]">
        Creating a new link later replaces this one.
      </Typography.Paragraph>
    </div>
  );
}

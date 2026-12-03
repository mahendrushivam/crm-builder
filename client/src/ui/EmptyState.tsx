import type { ReactNode } from 'react';
import { InboxOutlined } from '@ant-design/icons';
import { Typography } from 'antd';

export interface EmptyStateProps {
  message: string;
  description?: ReactNode;
  /** Call to action, e.g. a button to create the first item. */
  action?: ReactNode;
  icon?: ReactNode;
}

export function EmptyState({ message, description, action, icon }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <span className="text-4xl text-gray-400" aria-hidden="true">
        {icon ?? <InboxOutlined />}
      </span>
      <Typography.Text strong>{message}</Typography.Text>
      {description && (
        <Typography.Text type="secondary" className="max-w-md">
          {description}
        </Typography.Text>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

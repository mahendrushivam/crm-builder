import type { ReactNode } from 'react';
import { Typography } from 'antd';

export interface PageHeaderProps {
  title: ReactNode;
  /** One line explaining what the page is for. */
  description?: ReactNode;
  actions?: ReactNode;
}

/** Page title (the page's only <h1>), optional description and right-aligned actions. */
export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <Typography.Title level={1} className="!mb-0 !text-[22px] !font-semibold !leading-8">
          {title}
        </Typography.Title>
        {description && (
          <Typography.Paragraph type="secondary" className="!mb-0 !mt-1">
            {description}
          </Typography.Paragraph>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

import { Tag, Typography } from 'antd';
import { ClockCircleOutlined } from '@ant-design/icons';
import { formatDate } from '../lib/format';

const DUE_SOON_DAYS = 30;

export interface ReviewDateTagProps {
  reviewDate: string | null;
  now?: Date;
  /** Shorter labels for table cells where the column header already says "Review". */
  compact?: boolean;
}

/** Review date status: overdue (red), due within 30 days (orange), later (plain), or none. */
export function ReviewDateTag({
  reviewDate,
  now = new Date(),
  compact = false,
}: ReviewDateTagProps) {
  if (!reviewDate) {
    return <Typography.Text type="secondary">{compact ? '—' : 'No review date'}</Typography.Text>;
  }

  const date = new Date(reviewDate);
  const daysLeft = Math.ceil((date.getTime() - now.getTime()) / 86_400_000);

  if (daysLeft < 0) {
    return (
      <Tag color="red" icon={<ClockCircleOutlined />}>
        {compact ? 'Overdue' : 'Review overdue'} · {formatDate(reviewDate)}
      </Tag>
    );
  }
  if (daysLeft <= DUE_SOON_DAYS) {
    return (
      <Tag color="orange" icon={<ClockCircleOutlined />}>
        {compact ? 'Due' : 'Review by'} {formatDate(reviewDate)}
      </Tag>
    );
  }
  return <Tag>{compact ? formatDate(reviewDate) : `Review by ${formatDate(reviewDate)}`}</Tag>;
}

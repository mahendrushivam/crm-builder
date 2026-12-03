import { Tooltip } from 'antd';
import { formatDateTime, formatRelative } from '../lib/format';

export interface RelativeTimeProps {
  value: string;
}

/** "2 days ago", with the exact date and time on hover and for assistive tech. */
export function RelativeTime({ value }: RelativeTimeProps) {
  const exact = formatDateTime(value);
  return (
    <Tooltip title={exact}>
      <time dateTime={value} title={exact} className="whitespace-nowrap">
        {formatRelative(value)}
      </time>
    </Tooltip>
  );
}

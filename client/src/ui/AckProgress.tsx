import { Progress } from 'antd';

export interface AckProgressProps {
  acknowledged: number;
  total: number;
}

/** "18/23" with a bar: green when at least 80% acknowledged, orange below. */
export function AckProgress({ acknowledged, total }: AckProgressProps) {
  const percent = total > 0 ? Math.round((acknowledged / total) * 100) : 0;
  return (
    <div className="w-[120px]" aria-label={`${acknowledged} of ${total} acknowledged`}>
      <div className="flex justify-between text-xs">
        <span>
          {acknowledged}/{total}
        </span>
        <span className="text-gray-600">{percent}%</span>
      </div>
      <Progress
        percent={percent}
        showInfo={false}
        size="small"
        strokeColor={percent >= 80 ? '#00a870' : '#fa8c16'}
        className="!m-0"
        aria-hidden="true"
      />
    </div>
  );
}

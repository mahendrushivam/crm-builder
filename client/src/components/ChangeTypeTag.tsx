import { Tag } from 'antd';
import type { ChangeType } from '../types';

/** "Material change" (people must re-acknowledge), "Minor change" or "Initial version". */
export function ChangeTypeTag({ changeType }: { changeType: ChangeType | null }) {
  if (changeType === 'material') return <Tag color="orange">Material change</Tag>;
  if (changeType === 'minor') return <Tag>Minor change</Tag>;
  if (changeType === 'initial') return <Tag>Initial version</Tag>;
  return null;
}

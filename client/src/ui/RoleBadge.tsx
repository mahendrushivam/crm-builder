import { Tag } from 'antd';
import type { Role } from '../types';
import { ROLE_LABELS } from '../lib/format';

export interface RoleBadgeProps {
  role: Role;
}

const ROLE_COLORS: Record<Role, string | undefined> = {
  admin: 'gold',
  editor: 'blue',
  viewer: undefined,
};

export function RoleBadge({ role }: RoleBadgeProps) {
  return <Tag color={ROLE_COLORS[role]}>{ROLE_LABELS[role] ?? role}</Tag>;
}

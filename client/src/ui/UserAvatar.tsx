import { Avatar } from 'antd';
import { initialsFromEmail } from '../lib/format';

// Every colour has ≥ 5:1 contrast with the white initials (WCAG AA).
const PALETTE = ['#2f54eb', '#08797c', '#ad4e00', '#722ed1', '#c41d7f', '#237804', '#1d39c4'];

function colorFor(email: string): string {
  let hash = 0;
  for (const char of email) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

export interface UserAvatarProps {
  email: string;
  /** Initials come from the name when there is one. */
  name?: string | null;
  size?: 'small' | 'default' | 'large';
  /** Grey, e.g. for deactivated people (still ≥ 4.5:1 with the white initials). */
  muted?: boolean;
}

function initials(email: string, name?: string | null): string {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return initialsFromEmail(email);
}

/** Initials avatar with a stable colour per person. Decorative; always shown next to the name/email. */
export function UserAvatar({ email, name, size = 'small', muted = false }: UserAvatarProps) {
  return (
    <Avatar
      size={size}
      style={{ backgroundColor: muted ? '#6b7280' : colorFor(email), flex: 'none' }}
      aria-hidden="true"
    >
      {initials(email, name)}
    </Avatar>
  );
}

import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);

/** "3 Feb 2026" */
export function formatDate(value: string | Date): string {
  return dayjs(value).format('D MMM YYYY');
}

/** "3 Feb 2026, 14:02" */
export function formatDateTime(value: string | Date): string {
  return dayjs(value).format('D MMM YYYY, HH:mm');
}

/** "2 days ago" */
export function formatRelative(value: string | Date, now: Date = new Date()): string {
  return dayjs(value).from(now);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type FileKind = 'pdf' | 'doc' | 'xls' | 'ppt' | 'image' | 'text' | 'file';

export function fileKind(mimeType: string): FileKind {
  if (mimeType === 'application/pdf') return 'pdf';
  if (mimeType.includes('wordprocessingml') || mimeType === 'application/msword') return 'doc';
  if (mimeType.includes('spreadsheetml') || mimeType === 'application/vnd.ms-excel') return 'xls';
  if (mimeType.includes('presentationml') || mimeType === 'application/vnd.ms-powerpoint')
    return 'ppt';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('text/')) return 'text';
  return 'file';
}

/** Whether the browser can show the file inline (the server enforces the same rule for safety). */
export function isPreviewable(mimeType: string): boolean {
  const kind = fileKind(mimeType);
  return kind === 'pdf' || kind === 'image' || kind === 'text';
}

/** "priya.shah@acme.com" → "PS"; "admin@acme.test" → "AD" */
export function initialsFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : local.slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** "priya.shah@acme.com" → "Priya Shah" (for people who haven't set a name). */
export function displayNameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

export function isOverdue(date: string | null, now: Date = new Date()): boolean {
  return date !== null && new Date(date) < now;
}

/** Whole days from now until `date` (negative once it has passed). */
export function daysUntil(date: string | Date, now: Date = new Date()): number {
  return Math.ceil((new Date(date).getTime() - now.getTime()) / 86_400_000);
}

/** The name people chose, or one derived from their email. */
export function personName(person: { name?: string | null; email: string }): string {
  return person.name?.trim() || displayNameFromEmail(person.email);
}

export const ROLE_LABELS = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' } as const;

export const ROLE_DESCRIPTIONS = {
  admin: 'Everything an Editor can do, plus team, roles, categories and settings.',
  editor: 'Add, amend and publish guidelines. No approval needed.',
  viewer: 'Read and acknowledge guidelines.',
} as const;

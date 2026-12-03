import { describe, expect, it } from 'vitest';
import {
  displayNameFromEmail,
  fileKind,
  formatDate,
  formatFileSize,
  formatRelative,
  initialsFromEmail,
  isOverdue,
  isPreviewable,
} from '../format';

describe('format helpers', () => {
  it('formats dates and sizes', () => {
    expect(formatDate('2026-02-03T10:00:00.000Z')).toBe('3 Feb 2026');
    expect(formatRelative('2026-01-01T00:00:00.000Z', new Date('2026-01-03T00:00:00.000Z'))).toBe(
      '2 days ago',
    );
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(5.8 * 1024 * 1024)).toBe('5.8 MB');
  });

  it('classifies file types and previewability', () => {
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(
      fileKind('application/vnd.openxmlformats-officedocument.presentationml.presentation'),
    ).toBe('ppt');
    expect(isPreviewable('image/png')).toBe(true);
    expect(isPreviewable('text/markdown')).toBe(true);
    expect(
      isPreviewable('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe(false);
  });

  it('derives names and initials from emails', () => {
    expect(initialsFromEmail('priya.shah@acme.com')).toBe('PS');
    expect(initialsFromEmail('admin@acme.test')).toBe('AD');
    expect(displayNameFromEmail('priya.shah@acme.com')).toBe('Priya Shah');
  });

  it('detects overdue dates', () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    expect(isOverdue('2026-05-31T00:00:00.000Z', now)).toBe(true);
    expect(isOverdue('2026-06-02T00:00:00.000Z', now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
  });
});

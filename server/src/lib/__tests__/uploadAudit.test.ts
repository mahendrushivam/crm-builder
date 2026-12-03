import { describe, expect, it } from 'vitest';
import { classifyUploads } from '../uploadAudit.js';

const HOUR = 60 * 60 * 1000;
const now = 10 * HOUR;

describe('classifyUploads', () => {
  it('separates orphaned, recent and missing files', () => {
    const result = classifyUploads(
      [
        { name: 'referenced.pdf', mtimeMs: 0 },
        { name: 'old-orphan.pdf', mtimeMs: now - 2 * HOUR },
        { name: 'in-flight.pdf', mtimeMs: now - 60_000 },
      ],
      new Set(['referenced.pdf', 'gone.pdf']),
      now,
      HOUR,
    );

    expect(result.orphaned.map((f) => f.name)).toEqual(['old-orphan.pdf']);
    expect(result.recent.map((f) => f.name)).toEqual(['in-flight.pdf']);
    expect(result.missing).toEqual(['gone.pdf']);
  });
});

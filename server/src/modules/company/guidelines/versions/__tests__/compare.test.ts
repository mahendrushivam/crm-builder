import { describe, expect, it } from 'vitest';
import { DiffTooLargeError, diffText } from '../compare.js';
import { normalizeText } from '../textExtraction.js';

describe('diffText', () => {
  it('reports added and removed lines with line numbers', () => {
    const result = diffText('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(result).toMatchObject({ added: 2, removed: 1 });
    const lines = result.blocks.flatMap((b) => (b.kind === 'lines' ? b.lines : []));
    expect(lines.map((l) => [l.type, l.text, l.oldNumber, l.newNumber])).toEqual([
      ['context', 'a', 1, 1],
      ['del', 'b', 2, null],
      ['add', 'B', null, 2],
      ['context', 'c', 3, 3],
      ['add', 'd', null, 4],
    ]);
  });

  it('highlights the words that changed inside a modified line', () => {
    const result = diffText('retained for 36 months\n', 'retained for 24 months\n');
    const lines = result.blocks.flatMap((b) => (b.kind === 'lines' ? b.lines : []));
    expect(lines[0].segments?.filter((s) => s.changed).map((s) => s.text)).toEqual(['36']);
    expect(lines[1].segments?.filter((s) => s.changed).map((s) => s.text)).toEqual(['24']);
  });

  it('collapses long unchanged runs but keeps context around changes', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
    const after = before.replace('line 15', 'line fifteen');
    const { blocks } = diffText(before, after, 2);
    expect(
      blocks.map((b) => (b.kind === 'skipped' ? `skip ${b.count}` : `${b.lines.length} lines`)),
    ).toEqual(['skip 12', '6 lines', 'skip 13']);
  });

  it('returns no blocks of changes for identical text', () => {
    const result = diffText('same\n', 'same\n');
    expect(result.added + result.removed).toBe(0);
  });

  it('refuses absurdly large inputs', () => {
    const huge = 'x\n'.repeat(20_001);
    expect(() => diffText(huge, 'x')).toThrow(DiffTooLargeError);
  });
});

describe('normalizeText', () => {
  it('normalises line endings, trailing spaces and blank runs', () => {
    expect(normalizeText('a  \r\nb\r\n\r\n\r\n\r\nc\t\n')).toBe('a\nb\n\nc');
  });
});

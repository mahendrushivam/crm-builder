import { diffLines, diffWordsWithSpace } from 'diff';

/** Line-level text diff with context, shaped for the "Compare versions" page (mock 05). */

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
  /** Word-level highlights for lines that were modified (paired removed/added lines). */
  segments?: DiffSegment[];
}

export type DiffBlock = { kind: 'lines'; lines: DiffLine[] } | { kind: 'skipped'; count: number };

export interface TextDiff {
  added: number;
  removed: number;
  blocks: DiffBlock[];
}

const MAX_LINES = 20_000;

export class DiffTooLargeError extends Error {}

function splitLines(value: string): string[] {
  const lines = value.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Pairs removed and added lines (modified lines) and marks which words changed. */
function highlightPairs(removed: DiffLine[], added: DiffLine[]) {
  const pairs = Math.min(removed.length, added.length);
  for (let i = 0; i < pairs; i++) {
    const parts = diffWordsWithSpace(removed[i].text, added[i].text);
    removed[i].segments = parts
      .filter((p) => !p.added)
      .map((p) => ({ text: p.value, changed: Boolean(p.removed) }));
    added[i].segments = parts
      .filter((p) => !p.removed)
      .map((p) => ({ text: p.value, changed: Boolean(p.added) }));
  }
}

export function diffText(before: string, after: string, context = 3): TextDiff {
  if (splitLines(before).length > MAX_LINES || splitLines(after).length > MAX_LINES) {
    throw new DiffTooLargeError('Too many lines to compare');
  }

  const lines: DiffLine[] = [];
  let oldNumber = 1;
  let newNumber = 1;
  let added = 0;
  let removed = 0;
  let pendingRemoved: DiffLine[] = [];

  for (const part of diffLines(before, after)) {
    const values = splitLines(part.value);
    if (part.removed) {
      for (const text of values) {
        const line: DiffLine = { type: 'del', text, oldNumber: oldNumber++, newNumber: null };
        lines.push(line);
        pendingRemoved.push(line);
        removed++;
      }
      continue;
    }
    if (part.added) {
      const addedLines: DiffLine[] = values.map((text) => ({
        type: 'add',
        text,
        oldNumber: null,
        newNumber: newNumber++,
      }));
      added += addedLines.length;
      highlightPairs(pendingRemoved, addedLines);
      lines.push(...addedLines);
      pendingRemoved = [];
      continue;
    }
    pendingRemoved = [];
    for (const text of values) {
      lines.push({ type: 'context', text, oldNumber: oldNumber++, newNumber: newNumber++ });
    }
  }

  // Keep `context` unchanged lines around each change; collapse the rest.
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.type === 'context') return;
    for (
      let i = Math.max(0, index - context);
      i <= Math.min(lines.length - 1, index + context);
      i++
    )
      keep[i] = true;
  });

  const blocks: DiffBlock[] = [];
  let run: DiffLine[] = [];
  let skipped = 0;
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped) blocks.push({ kind: 'skipped', count: skipped });
      skipped = 0;
      run.push(line);
    } else {
      if (run.length) blocks.push({ kind: 'lines', lines: run });
      run = [];
      skipped++;
    }
  });
  if (run.length) blocks.push({ kind: 'lines', lines: run });
  if (skipped) blocks.push({ kind: 'skipped', count: skipped });

  return { added, removed, blocks };
}

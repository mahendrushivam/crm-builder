import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractText as extractFromStore } from '../textExtraction.js';
import { LocalFileStore } from '../../../../../lib/fileStore.js';

let dir: string;
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'extract-'));
});
/** Extracts from a file in the temp dir, through a local file store rooted there. */
const extractText = (file: string, mimeType: string) =>
  extractFromStore(path.basename(file), mimeType, new LocalFileStore(dir));
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

describe('extractText', () => {
  it('reads text files', async () => {
    const file = path.join(dir, 'a.md');
    await fs.writeFile(file, '# Title\r\n\r\nBody  \n');
    expect(await extractText(file, 'text/markdown')).toEqual({
      content: '# Title\n\nBody',
      truncated: false,
    });
  });

  it('returns null for formats without text, and for broken files', async () => {
    const png = path.join(dir, 'a.png');
    await fs.writeFile(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(await extractText(png, 'image/png')).toBeNull();

    const badPdf = path.join(dir, 'bad.pdf');
    await fs.writeFile(badPdf, '%PDF-1.4 not really a pdf');
    expect(await extractText(badPdf, 'application/pdf')).toBeNull();

    expect(await extractText(path.join(dir, 'missing.txt'), 'text/plain')).toBeNull();
  });
});

describe('extractText (PDF)', () => {
  it('extracts text from a real PDF', async () => {
    const { buildPdf } = await import('../../../../../test/pdf.js');
    const file = path.join(dir, 'policy.pdf');
    await fs.writeFile(file, buildPdf(['Data Protection Policy', 'Data is kept for 24 months.']));
    const result = await extractText(file, 'application/pdf');
    expect(result?.content).toContain('Data Protection Policy');
    expect(result?.content).toContain('Data is kept for 24 months.');
  });
});

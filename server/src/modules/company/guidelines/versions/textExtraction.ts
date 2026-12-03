import { getFileStore, type FileStore } from '../../../../lib/fileStore.js';

/**
 * Text extraction for "compare versions" (M3). Best effort by design: anything that fails, times out
 * or isn't a text-bearing format returns null, and the UI falls back to side-by-side previews.
 */

/** Don't try to parse huge files; diffs of them wouldn't be readable anyway. */
export const MAX_EXTRACT_BYTES = 15 * 1024 * 1024;
/** Cap stored text so one document can't bloat the database. */
export const MAX_TEXT_CHARS = 500_000;
const TIMEOUT_MS = 15_000;

export interface ExtractedText {
  content: string;
  truncated: boolean;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Text extraction timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Normalises line endings and trailing whitespace so diffs show real changes only. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).join('\n\n');
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const mammoth = await import('mammoth');
  const { value } = await mammoth.default.extractRawText({ buffer });
  return value;
}

/** Extracts plain text from a stored file (by storage key). Null when there's none to compare. */
export async function extractText(
  filePath: string,
  mimeType: string,
  store: FileStore = getFileStore(),
): Promise<ExtractedText | null> {
  try {
    const size = await store.size(filePath);
    if (size === null || size > MAX_EXTRACT_BYTES) return null;

    let raw: string | null = null;
    if (mimeType.startsWith('text/')) {
      raw = (await store.readBuffer(filePath)).toString('utf8');
    } else if (mimeType === 'application/pdf') {
      raw = await withTimeout(extractPdf(await store.readBuffer(filePath)), TIMEOUT_MS);
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      raw = await withTimeout(extractDocx(await store.readBuffer(filePath)), TIMEOUT_MS);
    }
    if (raw === null) return null;

    const content = normalizeText(raw);
    if (!content) return null;
    return content.length > MAX_TEXT_CHARS
      ? { content: content.slice(0, MAX_TEXT_CHARS), truncated: true }
      : { content, truncated: false };
  } catch (err) {
    console.warn(`Text extraction failed for ${filePath}:`, (err as Error).message);
    return null;
  }
}

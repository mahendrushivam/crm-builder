import path from 'node:path';
import type { Response } from 'express';
import { sniffStoredKind } from './fileTypes.js';
import { FileNotFoundError, getFileStore } from './fileStore.js';
import { HttpError } from './http.js';

const OOXML_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

// Locks down anything rendered inline except PDFs: no scripts, no same-origin access.
// PDFs are exempt because Chromium refuses to load its PDF viewer in a sandboxed document.
const INLINE_SANDBOX_CSP =
  "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

export interface StoredFile {
  filePath: string;
  mimeType: string;
  title: string;
}

/** Builds an RFC 6266 Content-Disposition value with an ASCII fallback and a UTF-8 filename. */
export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** "Handbook" + stored "uuid-handbook.pdf" → "Handbook.pdf" (downloads previously had no extension). */
export function downloadFilename(title: string, storedPath: string): string {
  const extension = path.extname(storedPath).toLowerCase();
  const base = title.trim() || 'download';
  return extension && !base.toLowerCase().endsWith(extension) ? `${base}${extension}` : base;
}

function sendFile(res: Response, absolutePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    res.sendFile(absolutePath, (err) => (err ? reject(err) : resolve()));
  });
}

/** Streams from the store; local files go through sendFile so byte ranges (PDF viewers) work. */
async function sendFromStore(res: Response, key: string): Promise<void> {
  const store = getFileStore();
  if (store.localPath) return sendFile(res, store.localPath(key));
  const size = await store.size(key);
  if (size !== null) res.setHeader('Content-Length', String(size));
  await new Promise<void>((resolve, reject) => {
    store
      .createReadStream(key)
      .on('error', reject)
      .pipe(res)
      .on('finish', resolve)
      .on('error', reject);
  });
}

/**
 * Serves a stored upload safely (defect D2). The response type is derived from the file's
 * actual bytes, not the stored (client-supplied) MIME type:
 *  - preview: only PDF, PNG, JPEG and plain text render inline. Everything else is forced to download.
 *  - text is always served as text/plain, so an uploaded HTML file can never execute.
 */
export async function sendStoredFile(
  res: Response,
  file: StoredFile,
  mode: 'preview' | 'download',
): Promise<void> {
  let head: Buffer;
  try {
    head = await getFileStore().readHead(file.filePath);
  } catch (err) {
    if (err instanceof FileNotFoundError) throw new HttpError(404, 'File not found');
    throw err;
  }

  const kind = sniffStoredKind(head);
  const filename = downloadFilename(file.title, file.filePath);

  let contentType: string;
  switch (kind) {
    case 'pdf':
      contentType = 'application/pdf';
      break;
    case 'png':
      contentType = 'image/png';
      break;
    case 'jpeg':
      contentType = 'image/jpeg';
      break;
    case 'text':
      contentType = 'text/plain; charset=utf-8';
      break;
    default:
      contentType = OOXML_MIME_TYPES.has(file.mimeType)
        ? file.mimeType
        : 'application/octet-stream';
  }

  const renderInline = mode === 'preview' && kind !== 'binary';

  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    contentDisposition(renderInline ? 'inline' : 'attachment', filename),
  );
  if (renderInline && kind !== 'pdf') {
    res.setHeader('Content-Security-Policy', INLINE_SANDBOX_CSP);
  }
  res.setHeader('Cache-Control', 'private, no-store');

  await sendFromStore(res, file.filePath);
}

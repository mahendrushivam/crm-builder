import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Upload allowlist (defect D2).
 *
 * The browser-supplied MIME type is attacker-controlled, so it is never trusted: a file is
 * accepted only if its extension is allowlisted AND its leading bytes match that format.
 * The MIME type we store and serve comes from this table, not from the request.
 */

export const SNIFF_BYTES = 8192;

export type FileKind = 'pdf' | 'png' | 'jpeg' | 'docx' | 'xlsx' | 'pptx' | 'text';

interface FileTypeSpec {
  kind: FileKind;
  label: string;
  extensions: string[];
  mimeType: string;
  matches: (head: Buffer) => boolean;
}

const startsWith = (head: Buffer, signature: number[]) =>
  head.length >= signature.length && signature.every((byte, i) => head[i] === byte);

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // OOXML (docx/xlsx/pptx) files are zip archives

/** Plain text: no NUL bytes in the sniffed prefix. (Binary formats virtually always contain NULs.) */
const looksLikeText = (head: Buffer) => !head.includes(0x00);

const FILE_TYPES: FileTypeSpec[] = [
  {
    kind: 'pdf',
    label: 'PDF',
    extensions: ['.pdf'],
    mimeType: 'application/pdf',
    matches: (h) => startsWith(h, PDF_SIGNATURE),
  },
  {
    kind: 'png',
    label: 'PNG',
    extensions: ['.png'],
    mimeType: 'image/png',
    matches: (h) => startsWith(h, PNG_SIGNATURE),
  },
  {
    kind: 'jpeg',
    label: 'JPG',
    extensions: ['.jpg', '.jpeg'],
    mimeType: 'image/jpeg',
    matches: (h) => startsWith(h, JPEG_SIGNATURE),
  },
  {
    kind: 'docx',
    label: 'DOCX',
    extensions: ['.docx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    matches: (h) => startsWith(h, ZIP_SIGNATURE),
  },
  {
    kind: 'xlsx',
    label: 'XLSX',
    extensions: ['.xlsx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    matches: (h) => startsWith(h, ZIP_SIGNATURE),
  },
  {
    kind: 'pptx',
    label: 'PPTX',
    extensions: ['.pptx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    matches: (h) => startsWith(h, ZIP_SIGNATURE),
  },
  {
    kind: 'text',
    label: 'TXT',
    extensions: ['.txt'],
    mimeType: 'text/plain',
    matches: looksLikeText,
  },
  {
    kind: 'text',
    label: 'MD',
    extensions: ['.md'],
    mimeType: 'text/markdown',
    matches: looksLikeText,
  },
];

export const ALLOWED_EXTENSIONS = FILE_TYPES.flatMap((t) => t.extensions);
export const ALLOWED_TYPES_LABEL = FILE_TYPES.map((t) => t.label).join(', ');

export interface DetectedFileType {
  kind: FileKind;
  mimeType: string;
  extension: string;
}

/** Validates an upload. Returns null when the file is not an allowed type or its content doesn't match its extension. */
export function detectUploadType(originalName: string, head: Buffer): DetectedFileType | null {
  const extension = path.extname(originalName).toLowerCase();
  const spec = FILE_TYPES.find((t) => t.extensions.includes(extension));
  if (!spec || !spec.matches(head)) return null;
  return { kind: spec.kind, mimeType: spec.mimeType, extension };
}

/**
 * Content-based classification of an already-stored file, used when serving.
 * This protects files uploaded before the allowlist existed (e.g. HTML with a spoofed MIME type):
 * the stored `mime_type` column is ignored for anything security-relevant.
 */
export function sniffStoredKind(head: Buffer): 'pdf' | 'png' | 'jpeg' | 'text' | 'binary' {
  if (startsWith(head, PDF_SIGNATURE)) return 'pdf';
  if (startsWith(head, PNG_SIGNATURE)) return 'png';
  if (startsWith(head, JPEG_SIGNATURE)) return 'jpeg';
  if (looksLikeText(head)) return 'text';
  return 'binary';
}

export async function readHead(filePath: string, bytes = SNIFF_BYTES): Promise<Buffer> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

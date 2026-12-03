import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { env } from '../env.js';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: env.uploadDir,
  filename: (_req, file, cb) => {
    const uniqueName = `${crypto.randomUUID()}-${file.originalname}`;
    cb(null, uniqueName);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

export function resolveUploadPath(relativePath: string): string {
  return path.join(env.uploadDir, relativePath);
}

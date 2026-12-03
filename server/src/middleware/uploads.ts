import fs from 'node:fs/promises';
import type { Request, Response, NextFunction } from 'express';
import { ALLOWED_TYPES_LABEL, detectUploadType, readHead } from '../lib/fileTypes.js';
import { HttpError, asyncHandler } from '../lib/http.js';
import { getFileStore } from '../lib/fileStore.js';

/**
 * Multer writes the file to disk before the handler runs. If the request then fails
 * (validation, permissions, not found, server error), the file would be orphaned.
 * Register this *before* multer so the uploaded file is removed on any 4xx/5xx response.
 *
 * The file is deleted *before* the response is finished, so by the time the client sees the
 * error the file is already gone (deleting after 'finish' raced with anything that looked at
 * the upload directory right away).
 */
export function cleanupUploadOnFailure(req: Request, res: Response, next: NextFunction) {
  const end = res.end.bind(res) as (...args: unknown[]) => Response;
  res.end = ((...args: unknown[]) => {
    const path = req.file?.path;
    if (res.statusCode >= 400 && path) {
      req.file!.path = '';
      fs.unlink(path)
        .catch(() => {})
        .finally(() => end(...args));
      return res;
    }
    return end(...args);
  }) as Response['end'];
  next();
}

/**
 * Enforces the upload allowlist by extension AND file signature (defect D2). On success,
 * `req.file.mimetype` is replaced with the server-detected type, so the client-supplied
 * value is never persisted.
 */
export const validateUploadedFile = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.file) return next();

    const head = await readHead(req.file.path);
    const detected = detectUploadType(req.file.originalname, head);

    if (!detected) {
      throw new HttpError(415, `Unsupported file type. Allowed types: ${ALLOWED_TYPES_LABEL}.`);
    }

    req.file.mimetype = detected.mimeType;
    // Hand the validated file to the configured store (a no-op for the local disk driver).
    await getFileStore().commitUpload(req.file.path, req.file.filename);
    next();
  },
);

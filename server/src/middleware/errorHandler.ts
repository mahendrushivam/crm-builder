import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { HttpError } from '../lib/http.js';
import { MAX_UPLOAD_BYTES } from '../lib/multer.js';

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

/**
 * Central error handler.
 *
 * Known client errors map to 4xx with a safe message. Anything unexpected is logged with a
 * request id and answered with a generic 500. Internal details (e.g. Drizzle errors, which
 * embed the SQL text) never reach the client (defect D8).
 */
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const maxMb = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));
      return res.status(413).json({ error: `File is too large. The maximum size is ${maxMb} MB.` });
    }
    return res.status(400).json({ error: 'Invalid file upload' });
  }

  const bodyError = err as BodyParserError;
  if (bodyError?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (bodyError?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }

  const requestId = crypto.randomUUID();
  console.error(`[${requestId}] ${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ error: 'Internal server error', requestId });
}

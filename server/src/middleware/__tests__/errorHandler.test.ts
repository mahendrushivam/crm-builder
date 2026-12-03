import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../lib/http.js';
import { errorHandler } from '../errorHandler.js';

function run(err: unknown) {
  const res = {
    headersSent: false,
    statusCode: 0,
    body: undefined as Record<string, unknown> | undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      this.body = body;
      return this;
    },
  };
  const req = { method: 'GET', originalUrl: '/api/x' } as Request;
  errorHandler(err, req, res as unknown as Response, vi.fn() as unknown as NextFunction);
  return res;
}

describe('errorHandler', () => {
  it('maps HttpError to its status and message', () => {
    const res = run(new HttpError(404, 'Not found'));
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('never leaks internal error details such as SQL (D8)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = run(new Error('Failed query: select "password_hash" from "users" where "id" = $1'));
    spy.mockRestore();

    expect(res.statusCode).toBe(500);
    expect(res.body?.error).toBe('Internal server error');
    expect(res.body?.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/select|password_hash/);
  });

  it('maps oversize uploads to 413', () => {
    const res = run(new multer.MulterError('LIMIT_FILE_SIZE'));
    expect(res.statusCode).toBe(413);
    expect(res.body?.error).toMatch(/25 MB/);
  });

  it('delegates when headers were already sent', () => {
    const next = vi.fn();
    const res = { headersSent: true } as unknown as Response;
    const err = new Error('late');
    errorHandler(err, {} as Request, res, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});

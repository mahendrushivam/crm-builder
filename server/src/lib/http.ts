import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * An error that maps directly to an HTTP response. Throw it from any handler
 * (sync or async) and the error handler turns it into `{ error: message }`.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

type AsyncRequestHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/**
 * Express 4 does not forward rejected promises to the error handler. Without this,
 * any error thrown inside an `async` handler becomes an unhandled rejection and
 * Node terminates the whole process (defect D1). Wrap every async handler.
 */
export function asyncHandler(fn: AsyncRequestHandler): RequestHandler {
  return function wrapped(req, res, next) {
    fn(req, res, next).catch(next);
  };
}

/**
 * True when a database error is a unique-constraint violation (Postgres SQLSTATE 23505).
 * Drizzle wraps driver errors, so the code may sit on `cause`.
 */
export function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | undefined)?.code;
  return code(err) === '23505' || code((err as { cause?: unknown } | undefined)?.cause) === '23505';
}

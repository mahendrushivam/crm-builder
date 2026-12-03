import { isAxiosError } from 'axios';

/** HTTP status of a failed API call, if there was a response. */
export function getApiErrorStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/**
 * User-facing message for a failed API call.
 * - 4xx: the server's `{ error }` message (e.g. "Unsupported file type…", "A user with this email already exists").
 * - 5xx: the generic fallback plus the server's request reference, so support can find the log entry.
 * - anything else (network errors, non-API errors): the fallback.
 */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError(error) || !error.response) return fallback;

  const { status, data } = error.response;
  const body = (data ?? {}) as { error?: unknown; requestId?: unknown };

  if (status >= 500) {
    return typeof body.requestId === 'string'
      ? `${fallback} (reference ${body.requestId.slice(0, 8)})`
      : fallback;
  }

  return typeof body.error === 'string' && body.error.trim() ? body.error : fallback;
}

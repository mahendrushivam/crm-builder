import { describe, expect, it } from 'vitest';
import { getApiErrorMessage, getApiErrorStatus } from '../errors';
import { apiError } from '../../test/apiError';

describe('getApiErrorMessage', () => {
  it('uses the server message for client errors', () => {
    const error = apiError(415, { error: 'Unsupported file type. Allowed types: PDF.' });
    expect(getApiErrorMessage(error, 'Upload failed')).toBe(
      'Unsupported file type. Allowed types: PDF.',
    );
  });

  it('uses the fallback plus a support reference for server errors', () => {
    const error = apiError(500, {
      error: 'Internal server error',
      requestId: '3f2a9c1e-aaaa-bbbb-cccc-ddddeeeeffff',
    });
    expect(getApiErrorMessage(error, 'Upload failed')).toBe('Upload failed (reference 3f2a9c1e)');
  });

  it('falls back for non-API errors and empty bodies', () => {
    expect(getApiErrorMessage(new Error('boom'), 'Upload failed')).toBe('Upload failed');
    expect(getApiErrorMessage(apiError(400, ''), 'Upload failed')).toBe('Upload failed');
  });
});

describe('getApiErrorStatus', () => {
  it('returns the HTTP status for API errors only', () => {
    expect(getApiErrorStatus(apiError(429, {}))).toBe(429);
    expect(getApiErrorStatus(new Error('x'))).toBeUndefined();
  });
});

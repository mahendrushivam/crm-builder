import { AxiosError, AxiosHeaders } from 'axios';

/** Builds the AxiosError the API client rejects with for an HTTP error response. */
export function apiError(status: number, data: unknown): AxiosError {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });
}

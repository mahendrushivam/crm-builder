import { QueryClient } from '@tanstack/react-query';
import { getApiErrorStatus } from '../api/errors';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Don't retry client errors (404, 403…): they won't succeed on a second try.
        retry: (failureCount, error) => {
          const status = getApiErrorStatus(error);
          if (status !== undefined && status < 500) return false;
          return failureCount < 2;
        },
      },
    },
  });
}

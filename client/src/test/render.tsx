import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

interface Options {
  /** Initial URL, e.g. '/company/guidelines/1?tab=versions'. */
  route?: string;
  /** Route pattern the element is mounted at, e.g. '/company/guidelines/:id'. */
  path?: string;
  /** Extra routes (e.g. a stub page to assert navigation). */
  extraRoutes?: Array<{ path: string; element: ReactElement }>;
}

export function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

/** Renders inside a fresh QueryClient and a MemoryRouter. */
export function renderWithProviders(
  ui: ReactElement,
  { route = '/', path = '*', extraRoutes = [] }: Options = {},
) {
  const queryClient = createTestQueryClient();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path} element={ui} />
          {extraRoutes.map((r) => (
            <Route key={r.path} path={r.path} element={r.element} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}

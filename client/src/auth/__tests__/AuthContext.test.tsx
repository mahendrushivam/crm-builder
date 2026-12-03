import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { useAuth } from '../useAuth';
import * as authApi from '../../api/auth';
import { apiClient } from '../../api/client';
import { AxiosError, AxiosHeaders } from 'axios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '../../test/render';

vi.mock('../../api/auth');

const mockedAuthApi = vi.mocked(authApi);

const MOCK_USER = {
  id: 1,
  email: 'admin@acme.test',
  name: null,
  role: 'admin' as const,
  companyId: 1,
  permissions: [],
};

function Probe() {
  const { user, loading, login, logout } = useAuth();

  if (loading) return <div>loading</div>;

  return (
    <div>
      <div>{user ? user.email : 'logged out'}</div>
      <button onClick={() => login('admin@acme.test', 'password123')}>Login</button>
      <button onClick={() => logout()}>Logout</button>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('starts as logged out when /me rejects', async () => {
    mockedAuthApi.me.mockRejectedValue(new Error('401'));

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('logged out')).toBeInTheDocument());
  });

  it('loads the current user when /me resolves', async () => {
    mockedAuthApi.me.mockResolvedValue(MOCK_USER);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('admin@acme.test')).toBeInTheDocument());
  });

  it('logs in and updates the user', async () => {
    mockedAuthApi.me.mockRejectedValue(new Error('401'));
    mockedAuthApi.login.mockResolvedValue(MOCK_USER);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('logged out')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));

    await waitFor(() => expect(screen.getByText('admin@acme.test')).toBeInTheDocument());
    expect(mockedAuthApi.login).toHaveBeenCalledWith('admin@acme.test', 'password123');
  });

  it('logs out and clears the user', async () => {
    mockedAuthApi.me.mockResolvedValue(MOCK_USER);
    mockedAuthApi.logout.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('admin@acme.test')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() => expect(screen.getByText('logged out')).toBeInTheDocument());
  });

  it('signs out locally when an API call reports an expired session', async () => {
    mockedAuthApi.me.mockResolvedValue(MOCK_USER);
    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config: { ...config, headers: new AxiosHeaders() },
        data: { error: 'Your session is no longer valid. Please log in again.' },
      });
    };

    try {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      expect(await screen.findByText('admin@acme.test')).toBeInTheDocument();

      await apiClient.get('/guidelines').catch(() => {});

      expect(await screen.findByText('logged out')).toBeInTheDocument();
      expect(
        await screen.findByText('Your session has expired. Please log in again.'),
      ).toBeInTheDocument();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });

  it("clears cached data on logout so the next user never sees the previous user's data", async () => {
    mockedAuthApi.me.mockResolvedValue(MOCK_USER);
    mockedAuthApi.logout.mockResolvedValue(undefined);
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(['guidelines', 'summary'], { total: 9 });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('admin@acme.test');
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() =>
      expect(queryClient.getQueryData(['guidelines', 'summary'])).toBeUndefined(),
    );
  });
});

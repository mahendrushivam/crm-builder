import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePage } from '../ProfilePage';
import * as authApi from '../../api/auth';
import * as useAuthModule from '../../auth/useAuth';

vi.mock('../../api/auth');
vi.mock('../../auth/useAuth');

const mockedAuthApi = vi.mocked(authApi);
const mockedUseAuth = vi.mocked(useAuthModule.useAuth);

describe('ProfilePage', () => {
  beforeEach(() => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        email: 'admin@acme.test',
        name: null,
        role: 'admin',
        companyId: 1,
        permissions: [],
      },
      loading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });
  });

  it('pre-fills the current email', () => {
    render(<ProfilePage />);
    expect(screen.getByDisplayValue('admin@acme.test')).toBeInTheDocument();
  });

  it('requires the current password', async () => {
    render(<ProfilePage />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Current password is required')).toBeInTheDocument();
    expect(mockedAuthApi.updateProfile).not.toHaveBeenCalled();
  });

  it('submits an email change with the current password', async () => {
    mockedAuthApi.updateProfile.mockResolvedValue({
      id: 1,
      email: 'new@acme.test',
      name: null,
      role: 'admin',
      companyId: 1,
      permissions: [],
    });

    render(<ProfilePage />);

    const emailInput = screen.getByDisplayValue('admin@acme.test');
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, 'new@acme.test');
    await userEvent.type(screen.getByLabelText('Current password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockedAuthApi.updateProfile).toHaveBeenCalledWith({
        email: 'new@acme.test',
        newPassword: undefined,
        currentPassword: 'password123',
      }),
    );
  });

  it('saves a name without asking for the password, and updates the session', async () => {
    const updated = {
      id: 1,
      email: 'admin@acme.test',
      name: 'Alex Morgan',
      role: 'admin' as const,
      companyId: 1,
      permissions: [],
    };
    mockedAuthApi.updateProfile.mockResolvedValue(updated);
    const updateUser = vi.fn();
    mockedUseAuth.mockReturnValue({ ...mockedUseAuth(), updateUser });

    render(<ProfilePage />);
    await userEvent.type(screen.getByLabelText('Full name'), '  Alex Morgan ');
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() =>
      expect(mockedAuthApi.updateProfile).toHaveBeenCalledWith({ name: 'Alex Morgan' }),
    );
    expect(updateUser).toHaveBeenCalledWith(updated);
  });
});

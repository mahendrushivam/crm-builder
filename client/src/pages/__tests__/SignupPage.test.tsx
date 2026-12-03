import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SignupPage } from '../SignupPage';
import * as useAuthModule from '../../auth/useAuth';

vi.mock('../../auth/useAuth');

const mockedUseAuth = vi.mocked(useAuthModule.useAuth);

function renderSignupPage() {
  return render(
    <MemoryRouter initialEntries={['/signup']}>
      <Routes>
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/login" element={<div>Login Page</div>} />
        <Route path="/" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SignupPage', () => {
  it('shows validation errors when submitted empty', async () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderSignupPage();
    await userEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(await screen.findByText('Company name is required')).toBeInTheDocument();
    expect(await screen.findByText('Email is required')).toBeInTheDocument();
  });

  it('registers and navigates to the dashboard', async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: vi.fn(),
      register,
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderSignupPage();
    await userEvent.type(screen.getByLabelText('Company name'), 'New Co');
    await userEvent.type(screen.getByLabelText('Email'), 'founder@new.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
    expect(register).toHaveBeenCalledWith('New Co', 'founder@new.test', 'password123', undefined);
  });

  it('shows an error when registration fails', async () => {
    const register = vi.fn().mockRejectedValue(new Error('409'));
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: vi.fn(),
      register,
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderSignupPage();
    await userEvent.type(screen.getByLabelText('Company name'), 'New Co');
    await userEvent.type(screen.getByLabelText('Email'), 'founder@new.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(
      await screen.findByText('Could not create your account. The email may already be in use.'),
    ).toBeInTheDocument();
  });

  it('redirects away if already logged in', () => {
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

    renderSignupPage();

    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });
});

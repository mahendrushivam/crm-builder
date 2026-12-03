import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../LoginPage';
import * as useAuthModule from '../../auth/useAuth';
import { apiError } from '../../test/apiError';

vi.mock('../../auth/useAuth');

const mockedUseAuth = vi.mocked(useAuthModule.useAuth);

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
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

    renderLoginPage();
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Email is required')).toBeInTheDocument();
    expect(await screen.findByText('Password is required')).toBeInTheDocument();
  });

  it('shows an error message when login fails', async () => {
    const login = vi.fn().mockRejectedValue(new Error('401'));
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderLoginPage();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
  });

  it('explains rate limiting instead of claiming the password is wrong', async () => {
    const login = vi.fn().mockRejectedValue(
      apiError(429, {
        error: 'Too many login attempts. Please wait a few minutes and try again.',
      }),
    );
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderLoginPage();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(
      await screen.findByText('Too many login attempts. Please wait a few minutes and try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Invalid email or password')).not.toBeInTheDocument();
  });

  it('tells deactivated people why they cannot sign in', async () => {
    const login = vi.fn().mockRejectedValue(
      apiError(403, {
        error: 'This account has been deactivated. Ask an admin of your company to reactivate it.',
      }),
    );
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderLoginPage();
    await userEvent.type(screen.getByLabelText('Email'), 'gone@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText(/This account has been deactivated/)).toBeInTheDocument();
  });

  it('navigates to the dashboard after a successful login', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderLoginPage();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
    expect(login).toHaveBeenCalledWith('admin@acme.test', 'password123');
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

    renderLoginPage();

    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });

  it('returns to the page the user originally asked for', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    render(
      <MemoryRouter
        initialEntries={[
          { pathname: '/login', state: { from: '/company/guidelines/4?tab=versions' } },
        ]}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/company/guidelines/:id" element={<div>Guideline 4</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.type(screen.getByLabelText('Email'), 'admin@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Guideline 4')).toBeInTheDocument();
  });

  it('ignores redirect targets outside the app', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login,
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/login', state: { from: '//evil.example/phish' } }]}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.type(screen.getByLabelText('Email'), 'admin@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '../ProtectedRoute';
import * as useAuthModule from '../useAuth';

vi.mock('../useAuth');

const mockedUseAuth = vi.mocked(useAuthModule.useAuth);

function renderProtectedRoute(roles?: Array<'admin' | 'editor' | 'viewer'>) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<ProtectedRoute roles={roles} />}>
          <Route path="/" element={<div>Protected Content</div>} />
        </Route>
        <Route path="/login" element={<div>Login Page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  it('shows a spinner while loading', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: true,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderProtectedRoute();

    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });

  it('redirects to /login when logged out', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    renderProtectedRoute();

    expect(screen.getByText('Login Page')).toBeInTheDocument();
  });

  it('renders the outlet when logged in', () => {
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

    renderProtectedRoute();

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('redirects to / when the role is not allowed', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        email: 'member@acme.test',
        name: null,
        role: 'viewer',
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

    render(
      <MemoryRouter initialEntries={['/admin-only']}>
        <Routes>
          <Route element={<ProtectedRoute roles={['admin']} />}>
            <Route path="/admin-only" element={<div>Admin Only</div>} />
          </Route>
          <Route path="/" element={<div>Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('Admin Only')).not.toBeInTheDocument();
    expect(screen.getByText('Home')).toBeInTheDocument();
  });

  it('allows access when the role is allowed', () => {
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

    renderProtectedRoute(['admin']);

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('remembers the requested page when redirecting to login', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    function LoginProbe() {
      const location = useLocation();
      return <div>from: {(location.state as { from?: string } | null)?.from}</div>;
    }

    render(
      <MemoryRouter initialEntries={['/company/guidelines/4?tab=versions']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/company/guidelines/:id" element={<div>Protected Content</div>} />
          </Route>
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('from: /company/guidelines/4?tab=versions')).toBeInTheDocument();
  });

  it('guards by permission', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 1,
        email: 'member@acme.test',
        name: null,
        role: 'viewer',
        companyId: 1,
        permissions: ['guidelines.view'],
      },
      loading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      acceptInvitation: vi.fn(),
      updateUser: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/company/team']}>
        <Routes>
          <Route element={<ProtectedRoute permission="team.view" />}>
            <Route path="/company/team" element={<div>Team page</div>} />
          </Route>
          <Route path="/" element={<div>Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.queryByText('Team page')).not.toBeInTheDocument();
  });
});

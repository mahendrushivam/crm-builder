import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardLayout } from '../DashboardLayout';
import * as useAuthModule from '../../auth/useAuth';
import * as companiesApi from '../../api/companies';
import * as guidelinesApi from '../../api/guidelines';
import { usePageTitle } from '../../layout/pageTitleContext';
import { ADMIN, EDITOR, VIEWER, authValue } from '../../test/fixtures';
import { expectNoA11yViolations } from '../../test/axe';
import { renderWithProviders } from '../../test/render';

vi.mock('../../auth/useAuth');
vi.mock('../../api/companies');
vi.mock('../../api/guidelines');

const mockedUseAuth = vi.mocked(useAuthModule.useAuth);

function DetailStub() {
  usePageTitle('Data Protection Policy');
  return <div>Detail content</div>;
}

function renderDashboard(route = '/') {
  return renderWithProviders(
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route path="/" element={<div>Home Content</div>} />
        <Route path="/company/guidelines/:id" element={<DetailStub />} />
        <Route path="/company/guidelines" element={<div>Guidelines list</div>} />
      </Route>
      <Route path="/login" element={<div>Login Page</div>} />
    </Routes>,
    { route },
  );
}

describe('DashboardLayout', () => {
  beforeEach(() => {
    vi.mocked(companiesApi.getCompany).mockResolvedValue({
      id: 1,
      name: 'Acme Inc',
      createdAt: '2026-01-01',
    });
    vi.mocked(guidelinesApi.getGuidelineSummary).mockResolvedValue({
      total: 5,
      acknowledged: 2,
      pending: 3,
      reviewOverdue: 1,
      drafts: null,
    });
  });

  it('shows the company, the signed-in user with role, and the page content', async () => {
    mockedUseAuth.mockReturnValue(authValue(ADMIN));
    renderDashboard();

    expect(await screen.findAllByText('Acme Inc')).not.toHaveLength(0);
    expect(screen.getByText('admin@acme.test')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('Home Content')).toBeInTheDocument();
  });

  it('shows the pending-acknowledgment count on Home', async () => {
    mockedUseAuth.mockReturnValue(authValue(VIEWER));
    renderDashboard();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(await within(nav).findByLabelText('3 pending')).toBeInTheDocument();
  });

  it('shows admin-only company sections to admins', () => {
    mockedUseAuth.mockReturnValue(authValue(ADMIN));
    renderDashboard();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    for (const label of ['Guidelines', 'Team', 'Activity', 'Settings']) {
      expect(within(nav).getByText(label)).toBeInTheDocument();
    }
  });

  it('shows editors the team (read-only), but not admin sections', () => {
    mockedUseAuth.mockReturnValue(authValue(EDITOR));
    renderDashboard();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByText('Team')).toBeInTheDocument();
    for (const label of ['Activity', 'Settings']) {
      expect(within(nav).queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("shows the person's name when they have one", () => {
    mockedUseAuth.mockReturnValue(authValue({ ...ADMIN, name: 'Alex Morgan' }));
    renderDashboard();
    expect(screen.getByRole('button', { name: /Alex Morgan.*account menu/ })).toBeInTheDocument();
  });

  it('hides admin-only sections from viewers', () => {
    mockedUseAuth.mockReturnValue(authValue(VIEWER));
    renderDashboard();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByText('Guidelines')).toBeInTheDocument();
    for (const label of ['Team', 'Activity', 'Settings']) {
      expect(within(nav).queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('builds breadcrumbs with the page title and sets the document title', async () => {
    mockedUseAuth.mockReturnValue(authValue(ADMIN));
    renderDashboard('/company/guidelines/4');

    const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(within(crumbs).getByRole('link', { name: 'Guidelines' })).toHaveAttribute(
      'href',
      '/company/guidelines',
    );
    expect(within(crumbs).getByText('Data Protection Policy')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Data Protection Policy · CRM Builder'));
  });

  it('searches guidelines from the header', async () => {
    mockedUseAuth.mockReturnValue(authValue(ADMIN));
    renderDashboard();
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Search guidelines' }),
      'privacy{enter}',
    );
    expect(await screen.findByText('Guidelines list')).toBeInTheDocument();
  });

  it('opens the account menu and logs out', async () => {
    const logout = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({ ...authValue(ADMIN), logout });
    renderDashboard();

    await userEvent.click(screen.getByRole('button', { name: /admin@acme\.test.*account menu/i }));
    expect(await screen.findByText('My profile')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Log out'));

    expect(logout).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText('Login Page')).toBeInTheDocument());
  });

  it('offers a skip link and has no serious accessibility violations', async () => {
    mockedUseAuth.mockReturnValue(authValue(ADMIN));
    const { container } = renderDashboard();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    await screen.findAllByText('Acme Inc');
    await expectNoA11yViolations(container);
  }, 120_000);
});

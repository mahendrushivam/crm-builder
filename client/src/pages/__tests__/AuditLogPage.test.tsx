import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLogPage } from '../AuditLogPage';
import * as auditLogsApi from '../../api/auditLogs';
import * as usersApi from '../../api/users';
import { expectNoA11yViolations } from '../../test/axe';
import { makeAuditEntry, makeTeam } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/auditLogs');
vi.mock('../../api/users');

const api = vi.mocked(auditLogsApi);

describe('AuditLogPage', () => {
  beforeEach(() => {
    vi.mocked(usersApi.listTeam).mockResolvedValue(makeTeam([]));
    api.listAuditLogs.mockResolvedValue({
      items: [
        makeAuditEntry({ id: 1, action: 'guideline.version_uploaded', metadata: { version: 3 }, entityId: 4, entityTitle: 'Data Protection Policy' }),
        makeAuditEntry({ id: 2, action: 'guideline.deleted', entityTitle: null, metadata: { title: 'Old Policy' } }),
      ],
      total: 2,
      page: 1,
      pageSize: 20,
    });
  });

  it('renders entries as readable sentences with links to guidelines', async () => {
    renderWithProviders(<AuditLogPage />, { route: '/company/activity' });
    expect(await screen.findByRole('link', { name: 'Data Protection Policy' })).toHaveAttribute(
      'href',
      '/company/guidelines/4',
    );
    expect(screen.getByText(/uploaded version 3 of/)).toBeInTheDocument();
    expect(screen.getByText('Old Policy')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Old Policy' })).not.toBeInTheDocument();
  });

  it('applies filters from the URL', async () => {
    renderWithProviders(<AuditLogPage />, { route: '/company/activity?type=guidelines&user=7&from=2026-01-01&to=2026-01-31' });
    await waitFor(() => expect(api.listAuditLogs).toHaveBeenCalled());
    const params = api.listAuditLogs.mock.calls[0][0]!;
    expect(params).toMatchObject({ type: 'guidelines', userId: 7, page: 1 });
    // Whole days: inclusive start, exclusive end (the day after "to").
    expect(new Date(params.from!).getDate()).toBe(1);
    expect(new Date(params.to!).getDate()).toBe(1);
    expect(new Date(params.to!).getMonth()).toBe(1);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('shows the empty state when there is no activity', async () => {
    api.listAuditLogs.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    renderWithProviders(<AuditLogPage />, { route: '/company/activity' });
    expect(await screen.findByText('No activity yet')).toBeInTheDocument();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderWithProviders(<AuditLogPage />, { route: '/company/activity' });
    await screen.findByText('Old Policy');
    await expectNoA11yViolations(container);
  }, 120_000);
});

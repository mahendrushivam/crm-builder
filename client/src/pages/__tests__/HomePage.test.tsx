import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../HomePage';
import * as guidelinesApi from '../../api/guidelines';
import * as companiesApi from '../../api/companies';
import * as useAuthModule from '../../auth/useAuth';
import { expectNoA11yViolations } from '../../test/axe';
import { ADMIN, VIEWER, authValue, makeGuideline, makeList } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines');
vi.mock('../../api/companies');
vi.mock('../../auth/useAuth');

const api = vi.mocked(guidelinesApi);

describe('HomePage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(VIEWER));
    vi.mocked(companiesApi.getCompany).mockResolvedValue({
      id: 1,
      name: 'Acme Inc',
      createdAt: '2026-01-01',
    });
    api.getGuidelineSummary.mockResolvedValue({
      total: 4,
      acknowledged: 3,
      pending: 1,
      reviewOverdue: 0,
      drafts: null,
    });
    api.listGuidelines.mockImplementation(async (params) =>
      params?.needsMyAck
        ? makeList([makeGuideline({ id: 2, title: 'Remote Work Policy' })])
        : makeList([
            makeGuideline({ id: 2, title: 'Remote Work Policy' }),
            makeGuideline({
              id: 3,
              title: 'Code of Conduct',
              acknowledgedAt: '2026-01-05T00:00:00.000Z',
            }),
          ]),
    );
  });

  it('lists what I still need to acknowledge, with a direct link', async () => {
    renderWithProviders(<HomePage />);
    const card = (await screen.findByText('Needs your acknowledgment')).closest(
      '.ant-card',
    ) as HTMLElement;
    expect(
      await within(card).findByRole('link', { name: 'Review & acknowledge Remote Work Policy' }),
    ).toHaveAttribute('href', '/company/guidelines/2');
    expect(api.listGuidelines).toHaveBeenCalledWith({ needsMyAck: true, pageSize: 5, sort: 'due' });
  });

  it('shows the due date and what changed for re-acknowledgments', async () => {
    const due = new Date(Date.now() + 2 * 86_400_000 - 3_600_000).toISOString();
    api.listGuidelines.mockImplementation(async (params) =>
      params?.needsMyAck
        ? makeList([
            makeGuideline({
              id: 2,
              title: 'Remote Work Policy',
              version: 3,
              ackDueAt: due,
              changeSummary: 'New equipment rules',
            }),
            makeGuideline({ id: 4, title: 'Expenses', ackDueAt: '2020-01-01T00:00:00.000Z' }),
          ])
        : makeList([]),
    );
    renderWithProviders(<HomePage />);
    expect(await screen.findByText('Due in 2 days')).toBeInTheDocument();
    expect(screen.getByText('“New equipment rules”')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('shows my progress and recent updates with their status', async () => {
    renderWithProviders(<HomePage />);
    expect(await screen.findByText('75%')).toBeInTheDocument();
    const recent = (await screen.findByText('Recently updated')).closest(
      '.ant-card',
    ) as HTMLElement;
    expect(await within(recent).findByText('Code of Conduct')).toBeInTheDocument();
    expect(within(recent).getByText('Acknowledged')).toBeInTheDocument();
    expect(within(recent).getByText('Pending')).toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
  });

  it('celebrates when everything is acknowledged', async () => {
    api.listGuidelines.mockResolvedValue(makeList([]));
    renderWithProviders(<HomePage />);
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });

  it('gives admins overdue reviews and shortcuts', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuidelineSummary.mockResolvedValue({
      total: 4,
      acknowledged: 3,
      pending: 1,
      reviewOverdue: 2,
      drafts: null,
    });
    renderWithProviders(<HomePage />);
    expect(await screen.findByText('2 guidelines need review')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review' })).toHaveAttribute(
      'href',
      '/company/guidelines?view=overdue',
    );
  });

  it('guides a brand-new company through setup', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuidelineSummary.mockResolvedValue({
      total: 0,
      acknowledged: 0,
      pending: 0,
      reviewOverdue: 0,
      drafts: null,
    });
    renderWithProviders(<HomePage />);
    expect(
      await screen.findByRole('link', { name: /Upload your first guideline/ }),
    ).toHaveAttribute('href', '/company/guidelines?new=1');
    expect(screen.getByRole('link', { name: /Invite your team/ })).toHaveAttribute(
      'href',
      '/company/team?invite=1',
    );
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderWithProviders(<HomePage />);
    await screen.findByText('Code of Conduct');
    await expectNoA11yViolations(container);
  }, 120_000);
});

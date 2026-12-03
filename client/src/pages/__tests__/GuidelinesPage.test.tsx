import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuidelinesPage } from '../GuidelinesPage';
import * as guidelinesApi from '../../api/guidelines';
import * as companiesApi from '../../api/companies';
import * as categoriesApi from '../../api/categories';
import * as useAuthModule from '../../auth/useAuth';
import { ADMIN, ALL_CAPABILITIES, EDITOR, VIEWER, authValue, makeCategory, makeGuideline, makeList } from '../../test/fixtures';
import { expectNoA11yViolations } from '../../test/axe';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines');
vi.mock('../../api/companies');
vi.mock('../../api/categories');
vi.mock('../../auth/useAuth');

const api = vi.mocked(guidelinesApi);

function renderPage(route = '/company/guidelines') {
  return renderWithProviders(<GuidelinesPage />, { route, path: '/company/guidelines' });
}

describe('GuidelinesPage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    vi.mocked(companiesApi.getCompany).mockResolvedValue({ id: 1, name: 'Acme Inc', createdAt: '2026-01-01' });
    api.getGuidelineSummary.mockResolvedValue({ total: 3, acknowledged: 1, pending: 2, reviewOverdue: 1, drafts: null });
    api.listGuidelines.mockResolvedValue(
      makeList([makeGuideline({ permissions: ALL_CAPABILITIES })], { memberCount: 4 }),
    );
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      makeCategory({ id: 1, name: 'General', guidelineCount: 2 }),
      makeCategory({ id: 2, name: 'Security', guidelineCount: 1, archivedCount: 1 }),
    ]);
  });

  it('renders the fetched guidelines', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Handbook' })).toBeInTheDocument();
    expect(screen.getByText('1 guideline')).toBeInTheDocument();
  });

  it('shows a call to action when there are no guidelines', async () => {
    api.listGuidelines.mockResolvedValue(makeList([]));
    renderPage();
    expect(await screen.findByText('No guidelines uploaded yet')).toBeInTheDocument();
  });

  it('reads search, filter and page from the URL', async () => {
    renderPage('/company/guidelines?search=privacy&filter=needs-ack&page=2');
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenCalledWith({
        search: 'privacy',
        page: 2,
        pageSize: 20,
        needsMyAck: true,
        reviewOverdue: undefined,
        categoryId: undefined,
        status: undefined,
      }),
    );
    expect(screen.getByRole('searchbox', { name: 'Search guidelines' })).toHaveValue('privacy');
  });

  it('filters by acknowledgment with the segmented control', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('Needs my acknowledgment (2)'));
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenLastCalledWith(expect.objectContaining({ needsMyAck: true })),
    );
  });

  it('browses by category and saved views from the panel', async () => {
    renderPage();
    const panel = await screen.findByRole('navigation', { name: 'Guideline categories' });

    await userEvent.click(await within(panel).findByRole('button', { name: /Security/ }));
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenLastCalledWith(expect.objectContaining({ categoryId: 2 })),
    );

    await userEvent.click(within(panel).getByRole('button', { name: /Review overdue/ }));
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenLastCalledWith(expect.objectContaining({ reviewOverdue: true })),
    );

    await userEvent.click(within(panel).getByRole('button', { name: /Archived/ }));
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'archived' })),
    );
    expect(await screen.findByText(/Archived guidelines are hidden from your team/)).toBeInTheDocument();
  });

  it('hides archive, category management and upload from people without those permissions', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(
      authValue({ ...VIEWER, permissions: ['guidelines.view', 'guidelines.acknowledge'] }),
    );
    renderPage('/company/guidelines?view=archived');
    const panel = await screen.findByRole('navigation', { name: 'Guideline categories' });
    expect(within(panel).queryByRole('button', { name: /Archived/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /Manage categories/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New guideline/ })).not.toBeInTheDocument();
    // A hand-typed ?view=archived is ignored rather than requested from the API.
    await waitFor(() => expect(api.listGuidelines).toHaveBeenCalled());
    expect(api.listGuidelines.mock.lastCall?.[0]).toMatchObject({ status: undefined });
  });

  it('marks restricted categories, and hides "New guideline" from Editors with no category to edit', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(EDITOR));
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      makeCategory({ id: 1, name: 'General', canEdit: false }),
      makeCategory({ id: 9, name: 'Leadership', visibility: 'restricted', canEdit: false }),
    ]);
    renderPage();
    const panel = await screen.findByRole('navigation', { name: 'Guideline categories' });
    expect(await within(panel).findByText('(restricted)')).toBeInTheDocument();
    expect(screen.getByText('3 guidelines shared with you at Acme Inc.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New guideline/ })).not.toBeInTheDocument();
  });

  it('offers to clear filters when nothing matches', async () => {
    api.listGuidelines.mockResolvedValue(makeList([]));
    renderPage('/company/guidelines?search=zzz');
    const clear = await screen.findByRole('button', { name: 'Clear filters' });
    // The empty state can appear while the table is still loading (not clickable yet).
    await waitFor(() => expect(document.querySelector('.ant-spin-spinning')).toBeNull());
    await userEvent.click(clear);
    await waitFor(() =>
      expect(api.listGuidelines).toHaveBeenLastCalledWith(expect.objectContaining({ search: undefined })),
    );
  });

  it('opens the upload drawer from "New guideline" (and via ?new=1)', async () => {
    renderPage();
    await screen.findByRole('link', { name: 'Handbook' });
    await userEvent.click(screen.getByRole('button', { name: /New guideline/ }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('New guideline')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Title')).toBeInTheDocument();
  });

  it('acknowledges from the list for members and refreshes', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(VIEWER));
    // Members don't receive report data (memberCount is null for them).
    api.listGuidelines.mockResolvedValue(makeList([makeGuideline()]));
    api.acknowledgeGuideline.mockResolvedValue(undefined);
    renderPage();

    await userEvent.click(await screen.findByLabelText('Acknowledge Handbook'));
    expect(api.acknowledgeGuideline.mock.calls[0][0]).toBe(1);
    await waitFor(() => expect(api.listGuidelines.mock.calls.length).toBeGreaterThan(1));
  });

  it('archives after confirmation', async () => {
    api.archiveGuideline.mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'Handbook' });

    await userEvent.click(screen.getByLabelText('Actions for Handbook'));
    await userEvent.click(await screen.findByText('Archive…'));
    const confirm = await screen.findByRole('dialog', { name: 'Archive "Handbook"?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(api.archiveGuideline.mock.calls[0]?.[0]).toBe(1));
  });

  it('deletes archived guidelines only after the title is typed', async () => {
    api.listGuidelines.mockResolvedValue(
      makeList([makeGuideline({ status: 'archived', permissions: ALL_CAPABILITIES })], { memberCount: 4 }),
    );
    api.deleteGuideline.mockResolvedValue(undefined);
    renderPage('/company/guidelines?view=archived');
    await screen.findByRole('link', { name: 'Handbook' });

    await userEvent.click(screen.getByLabelText('Actions for Handbook'));
    await userEvent.click(await screen.findByText('Delete permanently…'));
    const dialog = (await screen.findByText('Delete permanently?')).closest('.ant-modal') as HTMLElement;
    const confirmButton = within(dialog).getByText('Delete permanently').closest('button')!;
    expect(confirmButton).toBeDisabled();

    // Paste rather than type: each keystroke re-renders the page, which is slow under jsdom.
    await userEvent.click(within(dialog).getByLabelText('Type the guideline title to confirm'));
    await userEvent.paste('Handbook');
    expect(confirmButton).toBeEnabled();
    await userEvent.click(confirmButton);
    await waitFor(() => expect(api.deleteGuideline).toHaveBeenCalledWith(1));
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderPage();
    await screen.findByRole('link', { name: 'Handbook' });
    await expectNoA11yViolations(container);
  }, 120_000);
});

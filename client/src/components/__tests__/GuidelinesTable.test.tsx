import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { GuidelinesTable } from '../GuidelinesTable';
import { expectNoA11yViolations } from '../../test/axe';
import { ALL_CAPABILITIES, NO_CAPABILITIES, makeGuideline } from '../../test/fixtures';
import type { Guideline } from '../../types';

function renderTable(guidelines: Guideline[], { memberCount = null as number | null, compact = false } = {}) {
  const props = { onPageChange: vi.fn(), onAcknowledge: vi.fn(), onAction: vi.fn() };
  const result = render(
    <MemoryRouter>
      <GuidelinesTable
        guidelines={guidelines}
        loading={false}
        memberCount={memberCount}
        total={guidelines.length}
        page={1}
        pageSize={20}
        compact={compact}
        {...props}
      />
    </MemoryRouter>,
  );
  return { ...result, ...props };
}

async function openActions(title: string) {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${title}` }));
  return screen.findByRole('menu');
}

describe('GuidelinesTable', () => {
  it('renders each guideline with its category, owner and a link to its page', () => {
    renderTable([
      makeGuideline({ id: 3, title: 'Handbook', version: 2, categoryName: 'HR Policies', ownerEmail: 'priya.shah@acme.test' }),
    ]);
    expect(screen.getByRole('link', { name: 'Handbook' })).toHaveAttribute('href', '/company/guidelines/3');
    expect(screen.getByText('v2')).toBeInTheDocument();
    expect(screen.getByText(/HR Policies/)).toBeInTheDocument();
    expect(screen.getByText('Priya Shah')).toBeInTheDocument();
  });

  it('shows the empty state when there is no data', () => {
    renderTable([]);
    expect(screen.getByText('No guidelines uploaded yet')).toBeInTheDocument();
  });

  it('keeps per-row actions in a single menu, including a download link', async () => {
    renderTable([makeGuideline({ id: 3, title: 'Handbook' })]);
    const rowButtons = within(screen.getAllByRole('row')[1]).getAllByRole('button');
    expect(rowButtons.filter((b) => b.getAttribute('aria-label')?.startsWith('Actions'))).toHaveLength(1);

    const menu = await openActions('Handbook');
    expect(within(menu).getByRole('link', { name: /Download/ })).toHaveAttribute('href', '/api/guidelines/3/download');
  });

  it('offers only what the server allows for this guideline', async () => {
    const { onAction } = renderTable([
      makeGuideline({ permissions: { ...NO_CAPABILITIES, edit: true } }),
    ]);
    const menu = await openActions('Handbook');
    expect(within(menu).getByText('Edit details')).toBeInTheDocument();
    expect(within(menu).getByText('Upload new version')).toBeInTheDocument();
    expect(within(menu).queryByText('Archive…')).not.toBeInTheDocument();
    expect(within(menu).queryByText('Acknowledgment report')).not.toBeInTheDocument();

    await userEvent.click(within(menu).getByText('Edit details'));
    expect(onAction).toHaveBeenCalledWith('edit', expect.objectContaining({ id: 1 }));
  });

  it('hides modify actions when the user has no rights on the guideline', async () => {
    renderTable([makeGuideline()]);
    const menu = await openActions('Handbook');
    expect(within(menu).queryByText('Edit details')).not.toBeInTheDocument();
    expect(within(menu).queryByText(/Archive|Delete/)).not.toBeInTheDocument();
  });

  it('offers archive for published, and restore/delete for archived guidelines', async () => {
    const { onAction, unmount } = renderTable([makeGuideline({ permissions: ALL_CAPABILITIES })], { memberCount: 4 });
    let menu = await openActions('Handbook');
    await userEvent.click(within(menu).getByText('Archive…'));
    expect(onAction).toHaveBeenCalledWith('archive', expect.anything());
    expect(within(menu).queryByText('Delete permanently…')).not.toBeInTheDocument();
    unmount();

    const archived = renderTable(
      [makeGuideline({ status: 'archived', archivedAt: '2026-02-03T00:00:00.000Z', permissions: ALL_CAPABILITIES })],
      { memberCount: 4 },
    );
    expect(screen.getByText('Archived 3 Feb 2026')).toBeInTheDocument();
    menu = await openActions('Handbook');
    expect(within(menu).getByText('Restore')).toBeInTheDocument();
    await userEvent.click(within(menu).getByText('Delete permanently…'));
    expect(archived.onAction).toHaveBeenCalledWith('delete', expect.anything());
    expect(within(menu).queryByText('Edit details')).not.toBeInTheDocument();
  });

  it('marks unpublished guidelines and guidelines with a draft in progress', async () => {
    renderTable([
      makeGuideline({ id: 1, title: 'Travel', status: 'draft', permissions: { ...NO_CAPABILITIES, edit: true } }),
      makeGuideline({ id: 2, title: 'Handbook', version: 2, hasDraft: true, permissions: { ...NO_CAPABILITIES, edit: true } }),
    ]);
    expect(screen.getByText('Draft · not published')).toBeInTheDocument();
    expect(screen.getByText('Not published yet')).toBeInTheDocument();
    expect(screen.getByText('Draft v3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Acknowledge Travel' })).not.toBeInTheDocument();

    let menu = await openActions('Travel');
    expect(within(menu).getByText('Publish…')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    menu = await openActions('Handbook');
    expect(within(menu).getByText('Continue draft')).toBeInTheDocument();
  });

  it('shows an overdue tag when the review date has passed', () => {
    renderTable([makeGuideline({ reviewDate: '2020-01-01T00:00:00.000Z' })]);
    expect(screen.getByText(/Overdue · 1 Jan 2020/)).toBeInTheDocument();
  });

  it('lets people acknowledge, then shows it as acknowledged', async () => {
    const { onAcknowledge, unmount } = renderTable([makeGuideline({ id: 5 })]);
    await userEvent.click(screen.getByRole('button', { name: 'Acknowledge Handbook' }));
    expect(onAcknowledge).toHaveBeenCalledWith(5);
    unmount();

    renderTable([makeGuideline({ acknowledgedAt: '2026-01-02T00:00:00.000Z' })]);
    expect(screen.getByText('Acknowledged')).toBeInTheDocument();
  });

  it('shows report viewers team progress and the acknowledgment report', async () => {
    renderTable([makeGuideline({ acknowledgedCount: 3, permissions: ALL_CAPABILITIES })], { memberCount: 4 });
    expect(screen.getByLabelText('3 of 4 acknowledged')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Acknowledge/ })).not.toBeInTheDocument();

    const menu = await openActions('Handbook');
    expect(within(menu).getByRole('link', { name: 'Acknowledgment report' })).toHaveAttribute(
      'href',
      '/company/guidelines/1?tab=acknowledgments',
    );
  });

  it('renders cards in compact (mobile) mode', () => {
    renderTable([makeGuideline({ title: 'Handbook' })], { compact: true });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Handbook' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Handbook' })).toBeInTheDocument();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderTable(
      [
        makeGuideline({ id: 1, title: 'Handbook' }),
        makeGuideline({
          id: 2,
          title: 'Security policy',
          mimeType: 'application/pdf',
          reviewDate: '2020-01-01T00:00:00.000Z',
        }),
      ],
      { memberCount: 4 },
    );
    await expectNoA11yViolations(container);
  }, 120_000);
});

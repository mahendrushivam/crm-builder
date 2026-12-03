import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuidelineDetailPage } from '../GuidelineDetailPage';
import * as guidelinesApi from '../../api/guidelines';
import * as useAuthModule from '../../auth/useAuth';
import * as categoriesApi from '../../api/categories';
import { apiError } from '../../test/apiError';
import { expectNoA11yViolations } from '../../test/axe';
import {
  ADMIN,
  ALL_CAPABILITIES,
  VIEWER,
  authValue,
  makeCategory,
  makeGuidelineDetail,
  makeVersion,
} from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/guidelines')>();
  return {
    ...actual,
    getGuideline: vi.fn(),
    listGuidelineVersions: vi.fn(),
    listAcknowledgments: vi.fn(),
    acknowledgeGuideline: vi.fn(),
    deleteGuideline: vi.fn(),
    archiveGuideline: vi.fn(),
    unarchiveGuideline: vi.fn(),
    getGuidelineAccess: vi.fn(),
  };
});
vi.mock('../../auth/useAuth');
vi.mock('../../api/categories');

const api = vi.mocked(guidelinesApi);

function renderDetail(route = '/company/guidelines/1') {
  return renderWithProviders(<GuidelineDetailPage />, {
    route,
    path: '/company/guidelines/:id',
    extraRoutes: [{ path: '/company/guidelines', element: <div>Guidelines list</div> }],
  });
}

describe('GuidelineDetailPage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(VIEWER));
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([makeCategory()]);
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({
        title: 'Data Protection Policy',
        mimeType: 'application/pdf',
        version: 2,
      }),
    );
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({
        id: 12,
        versionNumber: 2,
        status: 'published',
        changeType: 'material',
        changeSummary: 'New retention period',
      }),
      makeVersion({
        id: 10,
        versionNumber: 1,
        status: 'superseded',
        mimeType: 'application/pdf',
        fileSize: 2048,
      }),
    ]);
  });

  it('shows the guideline with an inline preview and asks the member to acknowledge', async () => {
    renderDetail();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Data Protection Policy' }),
    ).toBeInTheDocument();
    expect(screen.getByText('v2 · current')).toBeInTheDocument();
    expect(screen.getByTitle('Preview of Data Protection Policy')).toHaveAttribute(
      'src',
      '/api/guidelines/1/preview',
    );
    expect(screen.getByText('Please read this guideline and acknowledge it')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download/ })).toHaveAttribute(
      'href',
      '/api/guidelines/1/download',
    );
  });

  it('acknowledges the current version', async () => {
    api.acknowledgeGuideline.mockResolvedValue(undefined);
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: /I have read v2/ }));
    expect(api.acknowledgeGuideline.mock.calls[0][0]).toBe(1);
    await waitFor(() => expect(api.getGuideline.mock.calls.length).toBeGreaterThan(1));
  });

  it('confirms an existing acknowledgment instead of asking again', async () => {
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({ acknowledgedAt: '2026-02-03T10:00:00.000Z' }),
    );
    renderDetail();
    expect(await screen.findByText('You acknowledged v1 on 3 Feb 2026.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have read/ })).not.toBeInTheDocument();
  });

  it('offers a download instead of a preview for Office files', async () => {
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    );
    renderDetail();
    expect(
      await screen.findByText("Preview isn't available for this file type"),
    ).toBeInTheDocument();
  });

  it('shows version history on the Versions tab (deep-linkable)', async () => {
    renderDetail('/company/guidelines/1?tab=versions');
    expect(await screen.findByText('Published · current')).toBeInTheDocument();
    expect(await screen.findByText('Superseded')).toBeInTheDocument();
    expect(screen.getByText('“New retention period”')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download v1' })).toHaveAttribute(
      'href',
      '/api/guidelines/1/versions/10/download',
    );
  });

  it('hides edit actions and the acknowledgment report from members who did not upload it', async () => {
    renderDetail('/company/guidelines/1?tab=acknowledgments');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: /Edit details/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Acknowledgments/ })).not.toBeInTheDocument();
    // An unavailable tab in the URL falls back to the overview.
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeInTheDocument();
  });

  it('gives admins the acknowledgment report', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({ acknowledgedCount: 1, memberCount: 2, permissions: ALL_CAPABILITIES }),
    );
    api.listAcknowledgments.mockResolvedValue([
      {
        userId: 1,
        email: 'admin@acme.test',
        acknowledgedAt: '2026-01-02T00:00:00.000Z',
        lastAcknowledgedVersion: 1,
        lastAcknowledgedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        userId: 2,
        email: 'member@acme.test',
        acknowledgedAt: null,
        lastAcknowledgedVersion: null,
        lastAcknowledgedAt: null,
      },
    ]);
    renderDetail('/company/guidelines/1?tab=acknowledgments');

    expect(await screen.findByText('1 of 2 acknowledged v1')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Pending (1)'));
    const list = screen.getByText('member@acme.test').closest('.ant-list')!;
    expect(within(list as HTMLElement).queryByText('admin@acme.test')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit details/ })).toBeInTheDocument();
  });

  it('shows category and owner', async () => {
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({ categoryName: 'Security', ownerEmail: 'sam.lee@acme.test' }),
    );
    renderDetail();
    expect(await screen.findAllByText('Security')).not.toHaveLength(0);
    expect(screen.getAllByText(/Sam Lee/).length).toBeGreaterThan(0);
  });

  it('lets admins archive from the detail page', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuideline.mockResolvedValue(makeGuidelineDetail({ permissions: ALL_CAPABILITIES }));
    api.archiveGuideline.mockResolvedValue(undefined);
    renderDetail();

    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByText('Archive…'));
    const confirm = await screen.findByRole('dialog', { name: /Archive "Handbook"\?/ });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(api.archiveGuideline.mock.calls[0]?.[0]).toBe(1));
  });

  it('explains archived guidelines, offers restore, and deletes only with typed confirmation', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({
        status: 'archived',
        archivedAt: '2026-03-01T00:00:00.000Z',
        permissions: ALL_CAPABILITIES,
      }),
    );
    api.deleteGuideline.mockResolvedValue(undefined);
    renderDetail();

    expect(await screen.findByText('Archived on 1 Mar 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have read/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restore/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit details/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByText('Delete permanently…'));
    const dialog = await screen.findByRole('dialog', { name: 'Delete permanently?' });
    // Paste rather than type: each keystroke re-renders the page, which is slow under jsdom.
    await userEvent.click(within(dialog).getByLabelText('Type the guideline title to confirm'));
    await userEvent.paste('Handbook');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));

    expect(await screen.findByText('Guidelines list')).toBeInTheDocument();
  });

  it('asks for re-acknowledgment after a material change and links to the diff', async () => {
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({
        version: 2,
        currentVersionId: 12,
        changeType: 'material',
        changeSummary: 'New retention period',
        lastAcknowledgment: { versionNumber: 1, acknowledgedAt: '2026-01-05T00:00:00.000Z' },
      }),
    );
    renderDetail();

    expect(
      await screen.findByText('This guideline changed since you last acknowledged it'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/You acknowledged v1 on 5 Jan 2026\. v2 is a material change/),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /See what changed/ })).toHaveAttribute(
      'href',
      '/company/guidelines/1/compare?from=10&to=12',
    );
    expect(screen.getByText('What changed in v2')).toBeInTheDocument();
    expect(screen.getByText('“New retention period”')).toBeInTheDocument();
  });

  it('tells people who acknowledged an earlier version that minor edits keep them up to date', async () => {
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({
        version: 3,
        acknowledgedAt: '2026-01-05T00:00:00.000Z',
        lastAcknowledgment: { versionNumber: 2, acknowledgedAt: '2026-01-05T00:00:00.000Z' },
      }),
    );
    renderDetail();
    expect(
      await screen.findByText(
        "You're up to date: you acknowledged v2, and later changes were minor.",
      ),
    ).toBeInTheDocument();
  });

  it('explains unpublished guidelines to editors and offers to publish', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({ status: 'draft', changeSummary: null, permissions: ALL_CAPABILITIES }),
    );
    renderDetail();

    expect(await screen.findByText('Not published yet')).toBeInTheDocument();
    expect(screen.getByText('Draft · not published')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish v1…' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I have read/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Acknowledgments/ })).not.toBeInTheDocument();
  });

  it('shows who can see it, and why, on the Access tab', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    api.getGuideline.mockResolvedValue(
      makeGuidelineDetail({ permissions: ALL_CAPABILITIES, memberCount: 2 }),
    );
    api.getGuidelineAccess.mockResolvedValue({
      category: { id: 9, name: 'Leadership', visibility: 'restricted' },
      accessGroups: [{ id: 5, name: 'Board' }],
      editorGroups: [],
      audience: [
        {
          id: 1,
          name: 'Alex Morgan',
          email: 'admin@acme.test',
          role: 'admin',
          reason: 'admin',
          via: [],
          canEdit: true,
        },
        {
          id: 3,
          name: 'Priya Shah',
          email: 'priya@acme.test',
          role: 'viewer',
          reason: 'group',
          via: ['Board'],
          canEdit: false,
        },
      ],
    });
    renderDetail('/company/guidelines/1?tab=access');

    expect(await screen.findByText('2 people can see this guideline')).toBeInTheDocument();
    expect(screen.getByText('Restricted')).toBeInTheDocument();
    expect(screen.getByText('priya@acme.test · Via Board')).toBeInTheDocument();
    expect(screen.getByText('1 person can edit it')).toBeInTheDocument();
    expect(screen.getByText('Admins only')).toBeInTheDocument();
  });

  it('hides the Access tab from people who cannot see reports', async () => {
    renderDetail('/company/guidelines/1?tab=access');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('tab', { name: 'Access' })).not.toBeInTheDocument();
    expect(api.getGuidelineAccess).not.toHaveBeenCalled();
  });

  it('shows a friendly not-found state', async () => {
    api.getGuideline.mockRejectedValue(apiError(404, { error: 'Not found' }));
    renderDetail();
    expect(await screen.findByText('Guideline not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to guidelines' })).toHaveAttribute(
      'href',
      '/company/guidelines',
    );
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderDetail();
    await screen.findByRole('heading', { level: 1 });
    await expectNoA11yViolations(container);
  }, 120_000);
});

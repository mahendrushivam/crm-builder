import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditGuidelineModal } from '../EditGuidelineModal';
import * as guidelinesApi from '../../api/guidelines';
import * as categoriesApi from '../../api/categories';
import * as useAuthModule from '../../auth/useAuth';
import { ADMIN, VIEWER, authValue, makeCategory, makeGuideline } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines');
vi.mock('../../api/categories');
vi.mock('../../auth/useAuth');

const api = vi.mocked(guidelinesApi);
const SAMPLE_GUIDELINE = makeGuideline({ description: 'Employee handbook' });

describe('EditGuidelineModal', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(VIEWER));
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      makeCategory({ id: 1, name: 'General' }),
      makeCategory({ id: 2, name: 'Security' }),
    ]);
    api.listOwnerCandidates.mockResolvedValue([
      { id: 1, email: 'admin@acme.test', name: null, role: 'admin' },
      { id: 2, email: 'jordan.diaz@acme.test', name: null, role: 'member' },
    ]);
  });

  it('renders nothing when there is no guideline', () => {
    renderWithProviders(
      <EditGuidelineModal guideline={null} onClose={vi.fn()} onUpdated={vi.fn()} />,
    );
    expect(screen.queryByText('Edit details')).not.toBeInTheDocument();
  });

  it('pre-fills the form and submits an update', async () => {
    api.updateGuideline.mockResolvedValue({ ...SAMPLE_GUIDELINE, title: 'Updated Handbook' });
    const onUpdated = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      <EditGuidelineModal guideline={SAMPLE_GUIDELINE} onClose={onClose} onUpdated={onUpdated} />,
    );

    const titleInput = await screen.findByDisplayValue('Handbook');
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Updated Handbook');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.updateGuideline).toHaveBeenCalledWith(
        1,
        'Updated Handbook',
        'Employee handbook',
        undefined,
        {},
      ),
    );
    expect(onUpdated).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('moves the guideline to another category', async () => {
    api.updateGuideline.mockResolvedValue(SAMPLE_GUIDELINE);
    renderWithProviders(
      <EditGuidelineModal guideline={SAMPLE_GUIDELINE} onClose={vi.fn()} onUpdated={vi.fn()} />,
    );

    await screen.findByDisplayValue('Handbook');
    await userEvent.click(screen.getByLabelText('Category'));
    await userEvent.click(await screen.findByTitle('Security'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.updateGuideline).toHaveBeenCalledWith(
        1,
        'Handbook',
        'Employee handbook',
        undefined,
        { categoryId: 2 },
      ),
    );
  });

  it('lets only admins reassign the owner', async () => {
    const { unmount } = renderWithProviders(
      <EditGuidelineModal guideline={SAMPLE_GUIDELINE} onClose={vi.fn()} onUpdated={vi.fn()} />,
    );
    await screen.findByDisplayValue('Handbook');
    expect(screen.queryByLabelText('Owner')).not.toBeInTheDocument();
    unmount();

    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    renderWithProviders(
      <EditGuidelineModal guideline={SAMPLE_GUIDELINE} onClose={vi.fn()} onUpdated={vi.fn()} />,
    );
    expect(await screen.findByLabelText('Owner')).toBeInTheDocument();
  });
});

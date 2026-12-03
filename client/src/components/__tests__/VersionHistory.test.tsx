import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VersionHistory } from '../VersionHistory';
import * as guidelinesApi from '../../api/guidelines';
import { apiError } from '../../test/apiError';
import { ALL_CAPABILITIES, makeGuideline, makeVersion } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/guidelines')>();
  return {
    ...actual,
    listGuidelineVersions: vi.fn(),
    restoreVersion: vi.fn(),
    discardDraft: vi.fn(),
  };
});

const api = vi.mocked(guidelinesApi);
const EDITABLE = makeGuideline({
  id: 1,
  version: 2,
  permissions: ALL_CAPABILITIES,
  hasDraft: true,
});

function renderHistory(guideline = EDITABLE, onContinueDraft = vi.fn()) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/company/guidelines/:id"
        element={
          <VersionHistory guideline={guideline} memberCount={4} onContinueDraft={onContinueDraft} />
        }
      />
      <Route path="/company/guidelines/:id/compare" element={<div>Compare page</div>} />
    </Routes>,
    { route: '/company/guidelines/1' },
  );
}

describe('VersionHistory', () => {
  beforeEach(() => {
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({
        id: 30,
        versionNumber: null,
        status: 'draft',
        changeSummary: 'Fix typo',
        changeType: 'minor',
      }),
      makeVersion({
        id: 20,
        versionNumber: 2,
        status: 'published',
        changeType: 'material',
        changeSummary: 'New rules',
        acknowledgedCount: 3,
      }),
      makeVersion({ id: 10, versionNumber: 1, status: 'superseded', changeType: 'initial' }),
    ]);
  });

  it('shows the draft, the current version and superseded versions with their change notes', async () => {
    renderHistory();
    expect(await screen.findByText('becomes v3 on publish')).toBeInTheDocument();
    expect(screen.getByText('Published · current')).toBeInTheDocument();
    expect(screen.getByText('Superseded')).toBeInTheDocument();
    expect(screen.getByText('“New rules”')).toBeInTheDocument();
    expect(screen.getByText('Material change')).toBeInTheDocument();
    expect(screen.getByText('3/4 acknowledged')).toBeInTheDocument();
  });

  it('continues the draft in the publish drawer', async () => {
    const onContinue = vi.fn();
    renderHistory(EDITABLE, onContinue);
    await userEvent.click(await screen.findByRole('button', { name: /Continue & publish/ }));
    expect(onContinue).toHaveBeenCalled();
  });

  it('restores an old version as a draft, offering to replace an existing draft', async () => {
    api.restoreVersion.mockRejectedValueOnce(
      apiError(409, { error: 'A draft is already in progress.' }),
    );
    api.restoreVersion.mockResolvedValueOnce(makeVersion({ status: 'draft' }));
    renderHistory();

    await userEvent.click(await screen.findByRole('button', { name: /Restore…/ }));
    const confirm = await screen.findByRole('dialog', { name: 'Restore v1?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Restore as draft' }));

    const replace = await screen.findByRole('dialog', { name: 'Replace the current draft?' });
    await userEvent.click(within(replace).getByRole('button', { name: 'Replace draft' }));
    await waitFor(() => expect(api.restoreVersion).toHaveBeenLastCalledWith(1, 10, true));
  });

  it('discards the draft after confirmation', async () => {
    api.discardDraft.mockResolvedValue(undefined);
    renderHistory();
    await userEvent.click(await screen.findByRole('button', { name: /Discard/ }));
    const confirm = await screen.findByRole('dialog', { name: 'Discard this draft?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(api.discardDraft).toHaveBeenCalledWith(1));
  });

  it('compares an old version with the current one', async () => {
    renderHistory();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Compare v1 with current version' }),
    );
    expect(await screen.findByText('Compare page')).toBeInTheDocument();
  });

  it('readers see published history only, without edit actions', async () => {
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({ id: 20, versionNumber: 2, status: 'published', changeType: 'material' }),
      makeVersion({ id: 10, versionNumber: 1, status: 'superseded' }),
    ]);
    renderHistory(makeGuideline({ version: 2 }));
    await screen.findByText('Published · current');
    expect(screen.queryByRole('button', { name: /Restore/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Discard/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Compare v1 with current version' }),
    ).toBeInTheDocument();
  });
});

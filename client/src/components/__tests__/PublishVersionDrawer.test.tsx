import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublishVersionDrawer } from '../PublishVersionDrawer';
import * as guidelinesApi from '../../api/guidelines';
import { apiError } from '../../test/apiError';
import { ALL_CAPABILITIES, makeGuideline, makeVersion } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/guidelines');

const api = vi.mocked(guidelinesApi);
const GUIDELINE = makeGuideline({
  id: 1,
  version: 4,
  currentVersionId: 40,
  permissions: ALL_CAPABILITIES,
});

function fileInput() {
  return document.querySelector('input[type="file"]') as HTMLInputElement;
}

function renderDrawer(guideline = GUIDELINE, onClose = vi.fn()) {
  renderWithProviders(<PublishVersionDrawer guideline={guideline} open onClose={onClose} />);
  return { onClose };
}

describe('PublishVersionDrawer', () => {
  beforeEach(() => {
    api.listGuidelineVersions.mockResolvedValue([makeVersion({ id: 40, versionNumber: 4 })]);
    api.saveDraft.mockResolvedValue(makeVersion({ status: 'draft', versionNumber: null }));
    api.publishDraft.mockResolvedValue({
      guideline: GUIDELINE,
      version: makeVersion({ versionNumber: 5 }),
      notified: 0,
    });
  });

  it('needs a file and a change note to publish a new version', async () => {
    renderDrawer();
    await userEvent.click(await screen.findByRole('button', { name: 'Publish v5' }));
    expect(await screen.findByText('Describe what changed')).toBeInTheDocument();
    expect(api.publishDraft).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('What changed?'), 'Retention reduced');
    await userEvent.click(screen.getByRole('button', { name: 'Publish v5' }));
    expect(await screen.findByText('Choose the file for the new version')).toBeInTheDocument();
  });

  it('uploads the draft, then publishes it against the version it started from', async () => {
    const { onClose } = renderDrawer();
    const file = new File(['new'], 'policy.pdf', { type: 'application/pdf' });
    await screen.findByText(/Current: v4/);
    await userEvent.upload(fileInput(), file);
    await userEvent.type(screen.getByLabelText('What changed?'), 'Retention reduced');
    await userEvent.click(screen.getByRole('button', { name: 'Publish v5' }));

    await waitFor(() => expect(api.publishDraft).toHaveBeenCalled());
    expect(api.saveDraft).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ file, changeSummary: 'Retention reduced', changeType: 'material' }),
    );
    expect(api.publishDraft).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ changeType: 'material', baseVersionId: 40 }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('pre-selects material and hides the due date for minor changes', async () => {
    renderDrawer();
    await screen.findByText(/Current: v4/);
    expect(await screen.findByLabelText(/Acknowledge by/)).toBeInTheDocument();
    await userEvent.click(screen.getByText('Minor: wording, formatting, contact details'));
    await waitFor(() => expect(screen.queryByLabelText(/Acknowledge by/)).not.toBeInTheDocument());
  });

  it('continues an existing draft without requiring a new file', async () => {
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({
        id: 50,
        status: 'draft',
        versionNumber: null,
        originalFilename: 'draft.pdf',
        changeSummary: 'Typo fix',
        changeType: 'minor',
      }),
      makeVersion({ id: 40, versionNumber: 4 }),
    ]);
    renderDrawer();
    expect(await screen.findByText('draft.pdf')).toBeInTheDocument();
    expect(screen.getByLabelText('What changed?')).toHaveValue('Typo fix');
    await userEvent.click(screen.getByRole('button', { name: 'Publish v5' }));
    await waitFor(() =>
      expect(api.publishDraft).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ changeType: 'minor' }),
      ),
    );
  });

  it('explains when someone else published first', async () => {
    api.publishDraft.mockRejectedValue(
      apiError(409, {
        error:
          'sam@acme.test published v5 while you were editing. Review the latest version, then publish again.',
      }),
    );
    renderDrawer();
    await screen.findByText(/Current: v4/);
    await userEvent.upload(fileInput(), new File(['x'], 'x.txt', { type: 'text/plain' }));
    await userEvent.type(screen.getByLabelText('What changed?'), 'Mine');
    await userEvent.click(screen.getByRole('button', { name: 'Publish v5' }));

    expect(await screen.findByText('A newer version was published')).toBeInTheDocument();
    expect(
      screen.getByText(/sam@acme\.test published v5 while you were editing/),
    ).toBeInTheDocument();
  });

  it('publishes a never-published guideline as v1 without asking for a change type', async () => {
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({ id: 60, status: 'draft', versionNumber: null }),
    ]);
    renderDrawer(
      makeGuideline({
        id: 1,
        status: 'draft',
        version: 0,
        currentVersionId: null,
        permissions: ALL_CAPABILITIES,
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Publish v1' }));
    await waitFor(() =>
      expect(api.publishDraft).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ changeType: undefined }),
      ),
    );
    expect(screen.queryByText('Type of change')).not.toBeInTheDocument();
  });

  it('saves as draft without publishing', async () => {
    renderDrawer();
    await screen.findByText(/Current: v4/);
    await userEvent.upload(fileInput(), new File(['x'], 'x.txt', { type: 'text/plain' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalled());
    expect(api.publishDraft).not.toHaveBeenCalled();
  });
});

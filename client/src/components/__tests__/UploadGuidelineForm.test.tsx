import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadGuidelineForm } from '../UploadGuidelineForm';
import * as guidelinesApi from '../../api/guidelines';
import { apiError } from '../../test/apiError';
import { makeCategory, makeGuideline } from '../../test/fixtures';
import * as categoriesApi from '../../api/categories';
import { renderWithProviders as render } from '../../test/render';

vi.mock('../../api/guidelines');
vi.mock('../../api/categories');

const mockedGuidelinesApi = vi.mocked(guidelinesApi);

function fileInput() {
  return document.querySelector('input[type="file"]') as HTMLInputElement;
}

describe('UploadGuidelineForm', () => {
  beforeEach(() => {
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      makeCategory({ id: 1, name: 'General' }),
      makeCategory({ id: 2, name: 'Security' }),
    ]);
  });

  it('blocks submit when the title or file is missing', async () => {
    render(<UploadGuidelineForm onUploaded={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByText('Title is required')).toBeInTheDocument();
    expect(mockedGuidelinesApi.uploadGuideline).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Title'), 'Handbook');
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Please select a file to upload')).toBeInTheDocument();
    expect(mockedGuidelinesApi.uploadGuideline).not.toHaveBeenCalled();
  });

  it('uploads the selected file with the given title and reports the new guideline', async () => {
    const created = makeGuideline({ id: 7 });
    mockedGuidelinesApi.uploadGuideline.mockResolvedValue(created);
    const onUploaded = vi.fn();
    render(<UploadGuidelineForm onUploaded={onUploaded} />);
    // Categories load asynchronously; the first one is the default.
    expect(await screen.findByTitle('General')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Title'), 'Handbook');
    const file = new File(['hello world'], 'handbook.txt', { type: 'text/plain' });
    await userEvent.upload(fileInput(), file);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(created));
    expect(mockedGuidelinesApi.uploadGuideline).toHaveBeenCalledWith('Handbook', '', file, undefined, 1);
  });

  it('shows the server reason when an upload is rejected', async () => {
    mockedGuidelinesApi.uploadGuideline.mockRejectedValue(
      apiError(415, { error: 'Unsupported file type. Allowed types: PDF, TXT.' }),
    );
    const onUploaded = vi.fn();
    render(<UploadGuidelineForm onUploaded={onUploaded} />);

    await userEvent.type(screen.getByLabelText('Title'), 'Handbook');
    await userEvent.upload(fileInput(), new File(['x'], 'notes.txt', { type: 'text/plain' }));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByText('Unsupported file type. Allowed types: PDF, TXT.')).toBeInTheDocument();
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('restricts the file picker to allowed types and explains them', () => {
    render(<UploadGuidelineForm onUploaded={vi.fn()} />);
    expect(fileInput().accept).toBe('.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.txt,.md');
    expect(screen.getByText(/up to 25 MB/)).toBeInTheDocument();
  });

  it('offers a cancel button when used in a drawer', async () => {
    const onCancel = vi.fn();
    render(<UploadGuidelineForm onUploaded={vi.fn()} onCancel={onCancel} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('only offers categories the person can add to, marking restricted ones', async () => {
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      makeCategory({ id: 1, name: 'General', canEdit: false }),
      makeCategory({ id: 2, name: 'Security', canEdit: true }),
      makeCategory({ id: 3, name: 'Leadership', canEdit: true, visibility: 'restricted' }),
    ]);
    render(<UploadGuidelineForm onUploaded={vi.fn()} defaultCategoryId={1} />);
    // General isn't editable, so the first editable category is pre-selected instead.
    expect(await screen.findByTitle('Security')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /Category/ }));
    expect(await screen.findByTitle('Leadership (restricted)')).toBeInTheDocument();
    expect(screen.queryByTitle('General')).not.toBeInTheDocument();
  });

  it('files the guideline in the pre-selected category', async () => {
    mockedGuidelinesApi.uploadGuideline.mockResolvedValue(makeGuideline());
    render(<UploadGuidelineForm onUploaded={vi.fn()} defaultCategoryId={2} />);

    expect(await screen.findByTitle('Security')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Title'), 'Access policy');
    await userEvent.upload(fileInput(), new File(['x'], 'a.txt', { type: 'text/plain' }));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() =>
      expect(mockedGuidelinesApi.uploadGuideline).toHaveBeenCalledWith('Access policy', '', expect.any(File), undefined, 2),
    );
  });

  it('saves a draft without publishing', async () => {
    const created = makeGuideline({ id: 8, status: 'draft' });
    mockedGuidelinesApi.uploadGuideline.mockResolvedValue(created);
    const onUploaded = vi.fn();
    render(<UploadGuidelineForm onUploaded={onUploaded} />);
    expect(await screen.findByTitle('General')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Title'), 'Travel policy');
    await userEvent.upload(fileInput(), new File(['x'], 't.txt', { type: 'text/plain' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(created));
    expect(mockedGuidelinesApi.uploadGuideline).toHaveBeenCalledWith(
      'Travel policy',
      '',
      expect.any(File),
      undefined,
      1,
      { publish: false },
    );
  });
});

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ComparePage } from '../ComparePage';
import * as guidelinesApi from '../../api/guidelines';
import { expectNoA11yViolations } from '../../test/axe';
import { makeGuidelineDetail, makeVersion } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import type { VersionComparison } from '../../types';

vi.mock('../../api/guidelines', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/guidelines')>();
  return {
    ...actual,
    getGuideline: vi.fn(),
    listGuidelineVersions: vi.fn(),
    compareVersions: vi.fn(),
  };
});

const api = vi.mocked(guidelinesApi);

const COMPARISON: VersionComparison = {
  from: {
    id: 10,
    versionNumber: 3,
    status: 'superseded',
    title: 'Policy',
    publishedAt: '2026-09-12T00:00:00Z',
    changeSummary: null,
  },
  to: {
    id: 20,
    versionNumber: 4,
    status: 'published',
    title: 'Policy',
    publishedAt: '2026-11-29T00:00:00Z',
    changeSummary: 'Shorter retention',
  },
  fields: [
    { field: 'title', label: 'Title', from: 'Policy', to: 'Policy', changed: false },
    {
      field: 'file',
      label: 'File',
      from: { name: 'v3.pdf', size: 2048 },
      to: { name: 'v4.pdf', size: 3072 },
      changed: true,
    },
  ],
  text: {
    status: 'available',
    truncated: false,
    diff: {
      added: 1,
      removed: 1,
      blocks: [
        { kind: 'skipped', count: 12 },
        {
          kind: 'lines',
          lines: [
            {
              type: 'del',
              text: 'Kept for 36 months',
              oldNumber: 13,
              newNumber: null,
              segments: [
                { text: 'Kept for ', changed: false },
                { text: '36', changed: true },
                { text: ' months', changed: false },
              ],
            },
            {
              type: 'add',
              text: 'Kept for 24 months',
              oldNumber: null,
              newNumber: 13,
              segments: [
                { text: 'Kept for ', changed: false },
                { text: '24', changed: true },
                { text: ' months', changed: false },
              ],
            },
          ],
        },
      ],
    },
  },
};

function renderCompare(route = '/company/guidelines/1/compare?from=10&to=20') {
  return renderWithProviders(<ComparePage />, { route, path: '/company/guidelines/:id/compare' });
}

describe('ComparePage', () => {
  beforeEach(() => {
    api.getGuideline.mockResolvedValue(makeGuidelineDetail({ title: 'Data Protection Policy' }));
    api.listGuidelineVersions.mockResolvedValue([
      makeVersion({ id: 20, versionNumber: 4, status: 'published', mimeType: 'application/pdf' }),
      makeVersion({ id: 10, versionNumber: 3, status: 'superseded', mimeType: 'application/pdf' }),
    ]);
    api.compareVersions.mockResolvedValue(COMPARISON);
  });

  it('shows what changed in the details and a highlighted text diff', async () => {
    renderCompare();
    expect(await screen.findByText('“Shorter retention”')).toBeInTheDocument();
    expect(api.compareVersions).toHaveBeenCalledWith(1, 10, 20);
    expect(screen.getByText('1 changed')).toBeInTheDocument();
    expect(screen.getByText('v4.pdf · 3.0 KB')).toBeInTheDocument();
    expect(screen.getByText('⋯ 12 unchanged lines ⋯')).toBeInTheDocument();
    const highlights = Array.from(document.querySelectorAll('mark')).map((m) => m.textContent);
    expect(highlights).toEqual(['36', '24']);
  });

  it('explains when there is no text to compare', async () => {
    api.compareVersions.mockResolvedValue({ ...COMPARISON, text: { status: 'unavailable' } });
    renderCompare();
    expect(await screen.findByText('No text to compare')).toBeInTheDocument();
  });

  it('switches to side-by-side previews', async () => {
    renderCompare();
    await screen.findByText('“Shorter retention”');
    await userEvent.click(screen.getByText('Side by side'));
    expect(await screen.findByTitle(/Preview of v3/)).toHaveAttribute(
      'src',
      '/api/guidelines/1/versions/10/preview',
    );
    expect(screen.getByTitle(/Preview of v4/)).toHaveAttribute(
      'src',
      '/api/guidelines/1/versions/20/preview',
    );
  });

  it('asks for two different versions', async () => {
    renderCompare('/company/guidelines/1/compare?from=10&to=10');
    expect(
      await screen.findByText('Choose two different versions to compare.'),
    ).toBeInTheDocument();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderCompare();
    await screen.findByText('“Shorter retention”');
    await expectNoA11yViolations(container);
  }, 120_000);
});

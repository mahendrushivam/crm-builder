import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReviewDateTag } from '../ReviewDateTag';

const now = new Date('2026-06-01T12:00:00.000Z');

describe('ReviewDateTag', () => {
  it('flags an overdue review', () => {
    render(<ReviewDateTag reviewDate="2026-05-01T00:00:00.000Z" now={now} />);
    expect(screen.getByText('Review overdue · 1 May 2026')).toBeInTheDocument();
  });

  it('warns when the review is due within 30 days', () => {
    render(<ReviewDateTag reviewDate="2026-06-20T00:00:00.000Z" now={now} />);
    expect(screen.getByText('Review by 20 Jun 2026').closest('.ant-tag')).toHaveClass(
      'ant-tag-orange',
    );
  });

  it('is neutral for later reviews and handles no date', () => {
    const { rerender } = render(<ReviewDateTag reviewDate="2026-12-01T00:00:00.000Z" now={now} />);
    expect(screen.getByText('Review by 1 Dec 2026').closest('.ant-tag')).not.toHaveClass(
      'ant-tag-orange',
    );
    rerender(<ReviewDateTag reviewDate={null} now={now} />);
    expect(screen.getByText('No review date')).toBeInTheDocument();
  });

  it('has a compact variant for table cells', () => {
    const { rerender } = render(
      <ReviewDateTag reviewDate="2026-05-01T00:00:00.000Z" now={now} compact />,
    );
    expect(screen.getByText('Overdue · 1 May 2026')).toBeInTheDocument();
    rerender(<ReviewDateTag reviewDate="2026-06-20T00:00:00.000Z" now={now} compact />);
    expect(screen.getByText('Due 20 Jun 2026')).toBeInTheDocument();
    rerender(<ReviewDateTag reviewDate="2026-12-01T00:00:00.000Z" now={now} compact />);
    expect(screen.getByText('1 Dec 2026')).toBeInTheDocument();
  });
});

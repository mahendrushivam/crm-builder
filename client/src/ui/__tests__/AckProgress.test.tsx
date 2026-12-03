import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AckProgress } from '../AckProgress';

describe('AckProgress', () => {
  it('shows the count, percentage and an accessible label', () => {
    render(<AckProgress acknowledged={18} total={23} />);
    expect(screen.getByText('18/23')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(screen.getByLabelText('18 of 23 acknowledged')).toBeInTheDocument();
  });

  it('handles an empty company', () => {
    render(<AckProgress acknowledged={0} total={0} />);
    expect(screen.getByText('0%')).toBeInTheDocument();
  });
});

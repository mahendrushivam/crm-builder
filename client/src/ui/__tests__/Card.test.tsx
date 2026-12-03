import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Card } from '../Card';

describe('Card', () => {
  it('renders a title and children', () => {
    render(<Card title="Card title">Content</Card>);
    expect(screen.getByText('Card title')).toBeInTheDocument();
    expect(screen.getByText('Content')).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LinkButton } from '../LinkButton';

describe('LinkButton', () => {
  it('is a single link (no nested button) that navigates client-side', async () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<LinkButton to="/next">Go</LinkButton>} />
          <Route path="/next" element={<div>Next page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'Go' });
    expect(link).toHaveAttribute('href', '/next');
    expect(link.querySelector('button')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();

    await userEvent.click(link);
    expect(await screen.findByText('Next page')).toBeInTheDocument();
  });
});

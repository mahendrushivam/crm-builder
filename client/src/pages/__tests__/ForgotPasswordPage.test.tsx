import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ForgotPasswordPage } from '../ForgotPasswordPage';
import * as authApi from '../../api/auth';

vi.mock('../../api/auth');

const mockedAuthApi = vi.mocked(authApi);

describe('ForgotPasswordPage', () => {
  it('submits the email and shows a generic confirmation', async () => {
    mockedAuthApi.forgotPassword.mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Email'), 'user@acme.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(
      await screen.findByText('If an account with that email exists, a reset link has been sent.'),
    ).toBeInTheDocument();
    expect(mockedAuthApi.forgotPassword).toHaveBeenCalledWith('user@acme.test');
  });
});

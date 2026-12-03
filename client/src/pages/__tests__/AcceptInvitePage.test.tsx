import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AcceptInvitePage } from '../AcceptInvitePage';
import * as invitationsApi from '../../api/invitations';
import * as useAuthModule from '../../auth/useAuth';
import { apiError } from '../../test/apiError';
import { expectNoA11yViolations } from '../../test/axe';
import { ADMIN, authValue } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/invitations');
vi.mock('../../auth/useAuth');

const api = vi.mocked(invitationsApi);

const PENDING = {
  status: 'pending' as const,
  companyName: 'Acme Inc',
  email: 'nina@acme.test',
  role: 'viewer' as const,
  groups: ['Engineering'],
  message: 'Welcome aboard!',
  expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
  invitedBy: { name: 'Alex Morgan', email: 'alex@acme.test' },
};

function renderPage() {
  return renderWithProviders(<AcceptInvitePage />, {
    route: '/invite/tok123',
    path: '/invite/:token',
    extraRoutes: [
      { path: '/', element: <div>Home page</div> },
      { path: '/login', element: <div>Login page</div> },
    ],
  });
}

describe('AcceptInvitePage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(null));
    api.lookupInvitation.mockResolvedValue(PENDING);
  });

  it('shows who invited them, locks the email and creates the account', async () => {
    const acceptInvitation = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuthModule.useAuth).mockReturnValue({ ...authValue(null), acceptInvitation });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Acme Inc' })).toBeInTheDocument();
    expect(screen.getByText('Alex Morgan')).toBeInTheDocument();
    expect(screen.getByText('“Welcome aboard!”')).toBeInTheDocument();
    expect(screen.getByText('Engineering')).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toHaveValue('nina@acme.test');
    expect(screen.getByLabelText('Work email')).toBeDisabled();
    expect(screen.getByText(/Invitation expires in 6 days/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Full name'), 'Nina Petrova');
    await userEvent.type(screen.getByLabelText('Create password'), 'Sunny-Day-2026');
    expect(screen.getByText('Strong')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Join Acme Inc' }));

    await waitFor(() =>
      expect(acceptInvitation).toHaveBeenCalledWith('tok123', 'Nina Petrova', 'Sunny-Day-2026'),
    );
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  it('requires a name and an 8+ character password', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Join Acme Inc' }));
    expect(await screen.findByText('Please enter your name')).toBeInTheDocument();
    expect(screen.getByText('Please choose a password')).toBeInTheDocument();
  });

  it('explains expired, used and unknown links', async () => {
    api.lookupInvitation.mockResolvedValue({ status: 'expired', companyName: 'Acme Inc' });
    const { unmount } = renderPage();
    expect(await screen.findByText('This invitation has expired')).toBeInTheDocument();
    expect(screen.getByText(/Ask an admin at Acme Inc to resend it/)).toBeInTheDocument();
    unmount();

    api.lookupInvitation.mockResolvedValue({ status: 'accepted', companyName: 'Acme Inc' });
    const used = renderPage();
    expect(await screen.findByText("You've already joined")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
    used.unmount();

    api.lookupInvitation.mockRejectedValue(apiError(404, { error: 'not valid' }));
    renderPage();
    expect(await screen.findByText("This invitation link isn't valid")).toBeInTheDocument();
  });

  it('shows the server reason when joining fails', async () => {
    const acceptInvitation = vi
      .fn()
      .mockRejectedValue(
        apiError(409, { error: 'An account with this email already exists. Sign in instead.' }),
      );
    vi.mocked(useAuthModule.useAuth).mockReturnValue({ ...authValue(null), acceptInvitation });
    renderPage();
    await userEvent.type(await screen.findByLabelText('Full name'), 'Nina');
    await userEvent.type(screen.getByLabelText('Create password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Join Acme Inc' }));
    expect(
      await screen.findByText('An account with this email already exists. Sign in instead.'),
    ).toBeInTheDocument();
  });

  it('lets the invitee decline', async () => {
    api.declineInvitation.mockResolvedValue(undefined);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Decline the invitation to Acme Inc?',
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Invitation declined')).toBeInTheDocument();
    expect(api.declineInvitation).toHaveBeenCalledWith('tok123');
  });

  it('warns when someone else is signed in on this browser', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    renderPage();
    expect(await screen.findByText(/You're signed in as admin@acme.test/)).toBeInTheDocument();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderPage();
    await screen.findByRole('heading', { name: 'Acme Inc' });
    await expectNoA11yViolations(container);
  }, 120_000);
});

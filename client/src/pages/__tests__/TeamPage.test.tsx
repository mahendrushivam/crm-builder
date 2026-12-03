import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamPage } from '../TeamPage';
import * as usersApi from '../../api/users';
import * as invitationsApi from '../../api/invitations';
import * as companiesApi from '../../api/companies';
import * as guidelinesApi from '../../api/guidelines';
import * as groupsApi from '../../api/groups';
import * as useAuthModule from '../../auth/useAuth';
import { expectNoA11yViolations } from '../../test/axe';
import {
  ADMIN,
  EDITOR,
  authValue,
  makeInvitation,
  makeGroup,
  makeMember,
  makeSummary,
  makeTeam,
} from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/users');
vi.mock('../../api/invitations');
vi.mock('../../api/companies');
vi.mock('../../api/guidelines');
vi.mock('../../api/groups');
vi.mock('../../auth/useAuth');

const users = vi.mocked(usersApi);
const invitations = vi.mocked(invitationsApi);

const alex = makeMember({
  id: 1,
  email: 'admin@acme.test',
  name: 'Alex Morgan',
  role: 'admin',
  registeredCompany: true,
  acknowledgedCount: 2,
});
const priya = makeMember({
  id: 3,
  email: 'priya.shah@acme.test',
  name: 'Priya Shah',
  role: 'viewer',
});
const riley = makeMember({
  id: 4,
  email: 'riley@acme.test',
  name: null,
  role: 'viewer',
  status: 'deactivated',
  deactivatedAt: '2026-01-03T00:00:00.000Z',
});

function renderTeam(route = '/company/team') {
  return renderWithProviders(<TeamPage />, { route, path: '/company/team' });
}

describe('TeamPage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    vi.mocked(companiesApi.getCompany).mockResolvedValue({
      id: 1,
      name: 'Acme Inc',
      createdAt: '2026-01-01',
    });
    vi.mocked(guidelinesApi.getGuidelineSummary).mockResolvedValue(makeSummary({ total: 17 }));
    users.listTeam.mockResolvedValue(
      makeTeam([alex, priya, riley], {
        stats: { active: 2, deactivated: 1, pendingInvitations: 1, groups: 0 },
      }),
    );
    invitations.listInvitations.mockResolvedValue({
      items: [makeInvitation()],
      counts: { open: 1, attention: 0, expired: 0, revoked: 0 },
    });
    vi.mocked(groupsApi.listGroups).mockResolvedValue([makeGroup({ id: 5, name: 'Leadership' })]);
    vi.mocked(groupsApi.getAccessPreview).mockResolvedValue({
      role: 'viewer',
      visibleGuidelines: 17,
      totalGuidelines: 20,
      categories: [],
    });
  });

  it('lists members with role, status, last activity and progress', async () => {
    renderTeam();
    expect(await screen.findByText('Priya Shah')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.getByText('Active members').previousSibling).toHaveTextContent('2');
    expect(
      screen.getByText('Pending invitations', { selector: 'div' }).previousSibling,
    ).toHaveTextContent('1');
    expect(screen.getByLabelText('2 of 2 acknowledged')).toBeInTheDocument();
    // Deactivated people show a Reactivate action instead of a role picker.
    expect(screen.getByText('Deactivated', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
    // You can't change your own role.
    expect(
      screen.queryByRole('combobox', { name: 'Role for Alex Morgan' }),
    ).not.toBeInTheDocument();
  });

  it('changes a role after confirmation', async () => {
    users.updateMember.mockResolvedValue({ ...priya, role: 'editor' });
    renderTeam();
    const select = await screen.findByRole('combobox', { name: 'Role for Priya Shah' });
    await userEvent.click(select);
    await userEvent.click(await screen.findByTitle('Editor'));

    const dialog = await screen.findByRole('dialog', { name: 'Make Priya Shah an Editor?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Make Editor' }));
    await waitFor(() => expect(users.updateMember).toHaveBeenCalledWith(3, { role: 'editor' }));
  });

  it('shows each member’s groups and lets admins change them', async () => {
    users.listTeam.mockResolvedValue(
      makeTeam([alex, { ...priya, groups: [{ id: 5, name: 'Leadership' }] }], {
        stats: { active: 2, deactivated: 0, pendingInvitations: 1, groups: 1 },
      }),
    );
    users.setMemberGroups.mockResolvedValue({ ...priya, groups: [] });
    renderTeam();
    const row = (await screen.findByText('Priya Shah')).closest('tr')!;
    expect(within(row).getByText('Leadership')).toBeInTheDocument();
    expect(
      screen.getByText('Groups', { selector: '.text-gray-600' }).previousSibling,
    ).toHaveTextContent('1');

    await userEvent.click(within(row).getByRole('button', { name: 'Actions for Priya Shah' }));
    await userEvent.click(await screen.findByText('Edit groups'));
    const dialog = await screen.findByRole('dialog', { name: 'Groups for Priya Shah' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save groups' }));
    await waitFor(() => expect(users.setMemberGroups).toHaveBeenCalledWith(3, [5]));
  });

  it('sends a password reset email', async () => {
    users.sendPasswordReset.mockResolvedValue(undefined);
    renderTeam();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Priya Shah' }));
    await userEvent.click(await screen.findByText('Send password reset'));
    await waitFor(() => expect(users.sendPasswordReset).toHaveBeenCalledWith(3));
  });

  it('deactivates after a clear warning', async () => {
    users.deactivateMember.mockResolvedValue({ ...priya, status: 'deactivated' });
    renderTeam();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Priya Shah' }));
    await userEvent.click(await screen.findByText('Deactivate (signs out now)'));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Priya Shah?' });
    expect(within(dialog).getByText(/signed out right away/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(users.deactivateMember).toHaveBeenCalledWith(3));
  });

  it('reactivates deactivated people', async () => {
    users.reactivateMember.mockResolvedValue({ ...riley, status: 'active' });
    renderTeam();
    await userEvent.click(await screen.findByRole('button', { name: 'Reactivate' }));
    await waitFor(() => expect(users.reactivateMember).toHaveBeenCalledWith(4));
  });

  it('shows pending invitations with delivery status and lets admins fix bounced ones', async () => {
    const bounced = makeInvitation({
      id: 9,
      email: 'dana@acme.con',
      role: 'editor',
      delivery: {
        status: 'bounced',
        attempts: 1,
        maxAttempts: 5,
        lastError: 'Hard bounce: domain does not exist',
        nextAttemptAt: null,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    invitations.listInvitations.mockResolvedValue({
      items: [makeInvitation(), bounced],
      counts: { open: 2, attention: 1, expired: 0, revoked: 0 },
    });
    invitations.resendInvitation.mockResolvedValue(undefined);
    renderTeam('/company/team?tab=invitations');

    expect(await screen.findByText('nina@acme.test')).toBeInTheDocument();
    expect(screen.getByText('Delivered')).toBeInTheDocument();
    expect(screen.getByText('Bounced')).toBeInTheDocument();
    expect(screen.getByText('Hard bounce: domain does not exist')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Resend invitation to nina@acme.test' }),
    );
    await waitFor(() => expect(invitations.resendInvitation).toHaveBeenCalledWith(7));

    await userEvent.click(screen.getByRole('button', { name: 'Fix & resend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix address and resend' });
    const input = within(dialog).getByLabelText('Email address');
    await userEvent.clear(input);
    await userEvent.paste('dana@acme.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resend invitation' }));
    await waitFor(() =>
      expect(invitations.resendInvitation).toHaveBeenCalledWith(9, 'dana@acme.com'),
    );
  });

  it('warns about undelivered invitations from the members tab', async () => {
    invitations.listInvitations.mockResolvedValue({
      items: [],
      counts: { open: 1, attention: 1, expired: 0, revoked: 0 },
    });
    renderTeam();
    expect(await screen.findByText("1 invitation couldn't be delivered")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review' }));
    await waitFor(() => expect(invitations.listInvitations).toHaveBeenCalledWith('attention'));
  });

  it('revokes an invitation after confirmation', async () => {
    invitations.revokeInvitation.mockResolvedValue(undefined);
    renderTeam('/company/team?tab=invitations');
    await userEvent.click(
      await screen.findByRole('button', { name: 'More actions for nina@acme.test' }),
    );
    await userEvent.click(await screen.findByText('Revoke'));
    const dialog = await screen.findByRole('dialog', {
      name: 'Revoke the invitation for nina@acme.test?',
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(invitations.revokeInvitation).toHaveBeenCalledWith(7));
  });

  it('shows the one-time role migration notice until dismissed', async () => {
    users.listTeam.mockResolvedValue(
      makeTeam([alex, priya], {
        roleMigration: {
          id: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
          metadata: { editors: [{ id: 2, email: 'jordan.diaz@acme.test' }], viewerCount: 1 },
        },
      }),
    );
    renderTeam();
    expect(await screen.findByText('Roles are now Admin, Editor and Viewer')).toBeInTheDocument();
    expect(
      screen.getByText(
        /1 member who had created or owned guidelines is now an Editor: Jordan Diaz/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByText('Roles are now Admin, Editor and Viewer')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('crm.roleMigrationSeen.1.5')).toBe('1');
  });

  it('is read-only for editors: no invitations, role pickers or member actions', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(EDITOR));
    users.listTeam.mockResolvedValue(
      makeTeam([alex, priya], {
        stats: { active: 2, deactivated: 0, pendingInvitations: null, groups: 0 },
      }),
    );
    renderTeam('/company/team?tab=invitations');

    expect(await screen.findByText('Priya Shah')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Invite members/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Pending invitations/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Role for Priya Shah' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Actions for Priya Shah' }),
    ).not.toBeInTheDocument();
    expect(invitations.listInvitations).not.toHaveBeenCalled();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderTeam();
    await screen.findByText('Priya Shah');
    await expectNoA11yViolations(container);
  }, 120_000);
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteMembersModal } from '../InviteMembersModal';
import * as invitationsApi from '../../../api/invitations';
import * as companiesApi from '../../../api/companies';
import * as guidelinesApi from '../../../api/guidelines';
import * as groupsApi from '../../../api/groups';
import { makeGroup, makeSummary } from '../../../test/fixtures';
import { renderWithProviders } from '../../../test/render';
import type { InvitePayload } from '../../../api/invitations';

vi.mock('../../../api/invitations');
vi.mock('../../../api/companies');
vi.mock('../../../api/guidelines');
vi.mock('../../../api/groups');

const api = vi.mocked(invitationsApi);

function dryRunResults(payload: InvitePayload) {
  return payload.emails.map((email) =>
    email === 'priya@acme.test'
      ? {
          email,
          status: 'already_member' as const,
          message: 'priya@acme.test is already a member of Acme Inc',
        }
      : email === 'dan@globex.test'
        ? {
            email,
            status: 'unavailable' as const,
            message: "dan@globex.test can't be invited (it may already be in use)",
          }
        : { email, status: 'will_invite' as const },
  );
}

function renderModal() {
  const onClose = vi.fn();
  const onInvited = vi.fn();
  renderWithProviders(<InviteMembersModal open onClose={onClose} onInvited={onInvited} />);
  return { onClose, onInvited };
}

async function addEmails(text: string) {
  await userEvent.click(screen.getByLabelText('Email addresses'));
  // A trailing separator turns the pasted text into address tags.
  await userEvent.paste(`${text},`);
}

describe('InviteMembersModal', () => {
  beforeEach(() => {
    vi.mocked(companiesApi.getCompany).mockResolvedValue({
      id: 1,
      name: 'Acme Inc',
      createdAt: '2026-01-01',
    });
    vi.mocked(guidelinesApi.getGuidelineSummary).mockResolvedValue(makeSummary({ total: 17 }));
    vi.mocked(groupsApi.listGroups).mockResolvedValue([makeGroup({ id: 5, name: 'Engineering' })]);
    vi.mocked(groupsApi.getAccessPreview).mockImplementation(async (params) => ({
      role: 'role' in params ? params.role : 'viewer',
      visibleGuidelines: 'groupIds' in params && params.groupIds.length ? 17 : 14,
      totalGuidelines: 20,
      categories: [
        {
          id: 1,
          name: 'HR Policies',
          visibility: 'everyone',
          published: 14,
          access: 'everyone',
          via: [],
          canEdit: false,
        },
        {
          id: 2,
          name: 'Engineering',
          visibility: 'restricted',
          published: 3,
          access:
            'group' in params || ('groupIds' in params && params.groupIds.length)
              ? 'group'
              : 'hidden',
          via: 'groupIds' in params && params.groupIds.length ? ['Engineering'] : [],
          canEdit: false,
        },
        {
          id: 3,
          name: 'Leadership',
          visibility: 'restricted',
          published: 3,
          access: 'hidden',
          via: [],
          canEdit: false,
        },
      ],
    }));
    api.inviteMembers.mockImplementation(async (payload) =>
      payload.dryRun
        ? { results: dryRunResults(payload), invited: 0 }
        : {
            results: payload.emails.map((email, i) => ({
              email,
              status: 'invited' as const,
              invitationId: i + 1,
            })),
            invited: payload.emails.length,
            ...(payload.send === false ? { inviteUrl: 'http://app.test/invite/abc' } : {}),
          },
    );
  });

  it('checks pasted addresses and says who will be skipped before sending', async () => {
    const { onInvited, onClose } = renderModal();
    expect(await screen.findByText('Invite members to Acme Inc')).toBeInTheDocument();

    await addEmails('nina@acme.test, Omar@Acme.test priya@acme.test; dan@globex.test');
    expect(await screen.findByText(/2 will be skipped/)).toBeInTheDocument();
    expect(screen.getByText(/priya@acme.test is already a member of Acme Inc/)).toBeInTheDocument();

    // Default role is Viewer; pick Editor.
    await userEvent.click(screen.getByRole('radio', { name: /^Editor/ }));
    // Access preview from the server: groups open restricted categories (mock 08).
    expect(
      await screen.findByText('These 2 people will be able to see 14 of 20 published guidelines'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Hidden: Engineering \(3\), Leadership \(3\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /Groups/ }));
    await userEvent.click(await screen.findByTitle('Engineering'));
    expect(
      await screen.findByText('These 2 people will be able to see 17 of 20 published guidelines'),
    ).toBeInTheDocument();
    expect(screen.getByText(/via Engineering: Engineering \(3\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Personal message/));
    await userEvent.paste('Welcome aboard!');

    await userEvent.click(screen.getByRole('button', { name: /Send 2 invitations/ }));
    await waitFor(() =>
      expect(api.inviteMembers).toHaveBeenLastCalledWith({
        emails: ['nina@acme.test', 'omar@acme.test'],
        role: 'editor',
        groupIds: [5],
        message: 'Welcome aboard!',
      }),
    );
    expect(onInvited).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('creates a link instead of an email for a single address', async () => {
    const { onInvited } = renderModal();
    await addEmails('nina@acme.test');
    const copy = screen.getByRole('button', { name: /Copy invite link instead/ });
    await waitFor(() => expect(copy).toBeEnabled());
    await userEvent.click(copy);

    expect(await screen.findByDisplayValue('http://app.test/invite/abc')).toBeInTheDocument();
    expect(screen.getByText('Invite link for nina@acme.test (Viewer)')).toBeInTheDocument();
    expect(api.inviteMembers).toHaveBeenLastCalledWith(
      expect.objectContaining({ emails: ['nina@acme.test'], send: false }),
    );
    expect(onInvited).toHaveBeenCalled();
  });

  it('keeps an address that was typed but not confirmed', async () => {
    renderModal();
    await userEvent.click(await screen.findByLabelText('Email addresses'));
    await userEvent.paste('nina@acme.test');
    await userEvent.click(screen.getByLabelText(/Personal message/));
    expect(await screen.findByRole('button', { name: /Send invitation/ })).toBeEnabled();
    expect(screen.getByText('nina@acme.test', { selector: '.ant-tag' })).toBeInTheDocument();
  });

  it('only allows sending once there is someone to invite', async () => {
    renderModal();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /Send invitation/ })).toBeDisabled();
    await addEmails('priya@acme.test');
    expect(await screen.findByText(/1 will be skipped/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Send invitation/ })).toBeDisabled();
  });
});

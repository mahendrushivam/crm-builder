import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesAccessPage } from '../RolesAccessPage';
import * as groupsApi from '../../api/groups';
import * as categoriesApi from '../../api/categories';
import * as usersApi from '../../api/users';
import * as useAuthModule from '../../auth/useAuth';
import { expectNoA11yViolations } from '../../test/axe';
import {
  ADMIN,
  ADMIN_PERMISSIONS,
  EDITOR_PERMISSIONS,
  VIEWER_PERMISSIONS,
  authValue,
  makeCategory,
  makeGroup,
  makeMember,
  makeTeam,
} from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';

vi.mock('../../api/groups');
vi.mock('../../api/categories');
vi.mock('../../api/users');
vi.mock('../../auth/useAuth');

const groups = vi.mocked(groupsApi);
const categories = vi.mocked(categoriesApi);

function renderPage() {
  return renderWithProviders(<RolesAccessPage />, {
    route: '/company/access',
    path: '/company/access',
  });
}

describe('RolesAccessPage', () => {
  beforeEach(() => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(authValue(ADMIN));
    groups.listRoles.mockResolvedValue([
      { role: 'admin', permissions: ADMIN_PERMISSIONS, activeMembers: 3 },
      { role: 'editor', permissions: EDITOR_PERMISSIONS, activeMembers: 5 },
      { role: 'viewer', permissions: VIEWER_PERMISSIONS, activeMembers: 15 },
    ]);
    groups.listGroups.mockResolvedValue([
      makeGroup({ id: 5, name: 'Leadership', canSee: [{ id: 9, name: 'Leadership' }] }),
      makeGroup({ id: 6, name: 'HR', canEdit: [{ id: 2, name: 'HR Policies' }] }),
    ]);
    categories.listCategories.mockResolvedValue([
      makeCategory({
        id: 2,
        name: 'HR Policies',
        guidelineCount: 6,
        accessGroups: [],
        editorGroups: [{ id: 6, name: 'HR' }],
      }),
      makeCategory({
        id: 9,
        name: 'Leadership',
        visibility: 'restricted',
        guidelineCount: 2,
        accessGroups: [{ id: 5, name: 'Leadership' }],
        editorGroups: [],
      }),
    ]);
    vi.mocked(usersApi.listTeam).mockResolvedValue(
      makeTeam([makeMember({ id: 3, name: 'Priya Shah', email: 'priya@acme.test' })]),
    );
  });

  it('shows the role matrix from the server, with counts and the Editor footnote', async () => {
    renderPage();
    expect((await screen.findAllByText('Admin (3)')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Viewer (15)').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Allowed in their categories')).toHaveLength(2);
    const row = screen.getByText('Archive / delete guidelines').closest('tr')!;
    expect(within(row).getAllByLabelText('Not allowed')).toHaveLength(2);
  });

  it('lists who can see and edit each category, and changes access', async () => {
    categories.updateCategoryAccess.mockResolvedValue(undefined);
    renderPage();
    const row = (await screen.findByText('HR Policies', { selector: 'span' })).closest('tr')!;
    expect(within(row).getByText('Everyone')).toBeInTheDocument();
    expect(within(row).getByText('HR')).toBeInTheDocument();
    const leadershipRow = screen
      .getByRole('button', { name: 'Change access to Leadership' })
      .closest('tr')!;
    expect(within(leadershipRow).getByText('Admins only')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Change access to HR Policies' }));
    const dialog = (await screen.findByText('Access to HR Policies')).closest(
      '.ant-modal',
    ) as HTMLElement;
    await userEvent.click(within(dialog).getByLabelText('Only these groups (and Admins)'));
    expect(
      within(dialog).getByText('Restricted categories are hidden entirely'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save access' }));
    await waitFor(() =>
      expect(categories.updateCategoryAccess).toHaveBeenCalledWith(2, {
        visibility: 'restricted',
        accessGroupIds: [],
        editorGroupIds: [6],
      }),
    );
  });

  it('explains when category restrictions are switched off for the company (rollout)', async () => {
    vi.mocked(useAuthModule.useAuth).mockReturnValue(
      authValue({ ...ADMIN, features: { scoped_access: false } }),
    );
    renderPage();
    expect(
      await screen.findByText("Category restrictions aren't switched on for your company yet"),
    ).toBeInTheDocument();
  });

  it('creates groups', async () => {
    groups.createGroup.mockResolvedValue({ id: 7 });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /New group/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New group' });
    await userEvent.click(within(dialog).getByLabelText('Name'));
    await userEvent.paste('Engineering');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save group' }));
    await waitFor(() => expect(groups.createGroup).toHaveBeenCalledWith('Engineering', []));
  });

  it('explains what deleting a group takes away', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Leadership' }));
    expect(await screen.findByText(/Its members lose access to: Leadership/)).toBeInTheDocument();
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderPage();
    await screen.findAllByText('Admin (3)');
    await screen.findByText('HR Policies', { selector: 'span' });
    await expectNoA11yViolations(container);
  }, 120_000);
});

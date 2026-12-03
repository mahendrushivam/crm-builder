/**
 * Golden path 3: restricted-category isolation (M5). A Leadership-only guideline is invisible to
 * everyone outside the Leadership group (list, search and direct link), and appears as soon as
 * someone is added to the group.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, invite, publishGuideline, signUp, unique } from '../support/app';
import { linkIn, waitForEmail } from '../support/mail';

test('restricted categories are invisible outside their groups', async ({ browser, page }) => {
  const id = unique('initech');
  const viewerEmail = `kim.${id}@example.test`;
  await signUp(page, `Initech ${id}`, 'Jordan Diaz', `jordan.${id}@example.test`);

  // Roles & access: a Leadership group and a Leadership category only it can see.
  await page.goto('/company/access');
  await page.getByRole('button', { name: 'New group' }).click();
  await page.getByRole('dialog', { name: 'New group' }).getByLabel('Name').fill('Leadership');
  await page
    .getByRole('dialog', { name: 'New group' })
    .getByRole('button', { name: 'Save group' })
    .click();
  await expect(page.getByText('Group Leadership created')).toBeVisible();

  await page.goto('/company/guidelines');
  await page.getByRole('button', { name: 'Manage categories' }).click();
  await page.getByRole('dialog').getByPlaceholder('New category name').fill('Leadership');
  await page.getByRole('dialog').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('dialog').getByText('Leadership')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/company/access');
  await page.getByRole('button', { name: 'Change access to Leadership' }).click();
  const access = page.getByRole('dialog', { name: 'Access to Leadership' });
  await access.getByLabel('Only these groups (and Admins)').check();
  await access.getByRole('combobox', { name: 'Groups that can see it' }).click();
  await page.keyboard.type('Leadership');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await access.getByRole('button', { name: 'Save access' }).click();
  await expect(page.getByText('Access to Leadership updated')).toBeVisible();

  await publishGuideline(page, 'Board Compensation', 'Pay bands for the board\n', {
    category: 'Leadership',
  });
  await publishGuideline(page, 'Travel Policy', 'Book economy\n');
  const boardUrl = await page
    .getByRole('link', { name: 'Board Compensation', exact: true })
    .getAttribute('href');

  // A Viewer outside the group: not in the list, not in search, and the direct link is "not found".
  await invite(page, viewerEmail, 'Viewer');
  const path = linkIn(
    await waitForEmail(viewerEmail, /invited you/),
    /http:\/\/localhost:\d+\/invite\/\S+/,
  );
  const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const viewer = await viewerContext.newPage();
  await acceptInvite(viewer, path, 'Kim Tran');
  await viewer.goto('/company/guidelines');
  await expect(viewer.getByRole('link', { name: 'Travel Policy', exact: true })).toBeVisible();
  await expect(viewer.getByText('Board Compensation')).toHaveCount(0);
  await expect(
    viewer.getByRole('navigation', { name: 'Guideline categories' }).getByText('Leadership'),
  ).toHaveCount(0);
  await viewer.goto('/company/guidelines?search=Board');
  await expect(viewer.getByText('No guidelines match')).toBeVisible();
  await viewer.goto(boardUrl!);
  await expect(viewer.getByText('Guideline not found')).toBeVisible();

  // Add them to Leadership: the guideline appears.
  await page.goto('/company/team');
  await page.getByRole('button', { name: 'Actions for Kim Tran' }).click();
  await page.getByText('Edit groups').click();
  const groups = page.getByRole('dialog', { name: 'Groups for Kim Tran' });
  await groups.getByRole('combobox').click();
  await page.keyboard.type('Leadership');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await groups.getByRole('button', { name: 'Save groups' }).click();
  await expect(page.getByText('Groups updated for Kim Tran')).toBeVisible();

  await viewer.goto(boardUrl!);
  await expect(viewer.getByRole('heading', { level: 1, name: 'Board Compensation' })).toBeVisible();
  await viewerContext.close();
});

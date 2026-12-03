import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Sunny-Day-2026';

/** Unique, readable ids so tests never collide (the database is shared within a run). */
export function unique(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

export async function signUp(page: Page, company: string, name: string, email: string) {
  await page.goto('/signup');
  await page.getByLabel('Company name').fill(company);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL('/');
}

export async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/');
}

/** Publishes a new guideline through the "New guideline" drawer. */
export async function publishGuideline(
  page: Page,
  title: string,
  content: string,
  options: { category?: string } = {},
) {
  await page.goto('/company/guidelines?new=1');
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('Title').fill(title);
  if (options.category) {
    // Click the select's visible box (antd overlays its search input with the selected value).
    // A normal click also waits for the drawer's opening animation to finish.
    await drawer
      .locator('.ant-select-selector')
      .filter({ has: page.locator('#categoryId') })
      .click();
    await page.locator(`.ant-select-item-option[title^="${options.category}"]`).click();
  }
  await drawer.locator('input[type=file]').setInputFiles({
    name: `${title.toLowerCase().replace(/\W+/g, '-')}.md`,
    mimeType: 'text/markdown',
    buffer: Buffer.from(content),
  });
  await drawer.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}

/** Invites one person from the Team page and returns nothing; read the email with waitForEmail. */
export async function invite(
  page: Page,
  email: string,
  role: 'Admin' | 'Editor' | 'Viewer',
  groups: string[] = [],
) {
  await page.goto('/company/team');
  await page.getByRole('button', { name: 'Invite members' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email addresses').click();
  await page.keyboard.type(email);
  await page.keyboard.press('Enter');
  await dialog.locator(`input[type=radio][value=${role.toLowerCase()}]`).check();
  for (const group of groups) {
    await dialog.getByRole('combobox', { name: /^Groups/ }).click();
    await page.keyboard.type(group);
    await page.keyboard.press('Enter');
  }
  await dialog.getByRole('button', { name: /Send invitation/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Opens an invite link, fills in name and password, and joins. */
export async function acceptInvite(page: Page, path: string, name: string) {
  await page.goto(path);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Create password').fill(PASSWORD);
  await page.getByRole('button', { name: /^Join / }).click();
  await expect(page).toHaveURL('/');
}

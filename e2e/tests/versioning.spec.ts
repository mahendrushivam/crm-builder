/**
 * Golden path 2: edit → draft → publish a material change → people are asked to re-acknowledge,
 * can see exactly what changed, and acknowledge the new version.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, invite, publishGuideline, signUp, unique } from '../support/app';
import { linkIn, waitForEmail } from '../support/mail';

test('draft → publish material change → re-acknowledge with a diff', async ({ browser, page }) => {
  const id = unique('globex');
  const viewerEmail = `priya.${id}@example.test`;
  await signUp(page, `Globex ${id}`, 'Sam Lee', `sam.${id}@example.test`);
  await publishGuideline(
    page,
    'Remote Work Policy',
    'Remote work\n\n- Core hours 10:00-15:00\n- Stipend: 500 per year\n',
  );
  await invite(page, viewerEmail, 'Viewer');
  const path = linkIn(
    await waitForEmail(viewerEmail, /invited you/),
    /http:\/\/localhost:\d+\/invite\/\S+/,
  );

  const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const viewer = await viewerContext.newPage();
  await acceptInvite(viewer, path, 'Priya Shah');
  await viewer.goto('/company/guidelines');
  await viewer.getByRole('link', { name: 'Remote Work Policy', exact: true }).click();
  await viewer.getByRole('button', { name: 'I have read v1' }).click();
  await expect(viewer.getByText(/You acknowledged v1/)).toBeVisible();

  // The admin saves a draft first: readers still see v1.
  await page.goto('/company/guidelines');
  await page.getByRole('link', { name: 'Remote Work Policy', exact: true }).click();
  await page.getByRole('button', { name: 'New version' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.locator('input[type=file]').setInputFiles({
    name: 'remote-v2.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(
      'Remote work\n\n- Core hours 10:00-15:00\n- Stipend: 750 per year\n- Annual home-office safety check\n',
    ),
  });
  await drawer.getByLabel('What changed?').fill('Stipend raised to 750; annual safety check added');
  await drawer.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Draft v2 in progress')).toBeVisible();
  await viewer.reload();
  await expect(viewer.getByText(/You acknowledged v1/)).toBeVisible();

  // Publish the draft as a material change, notifying people.
  await page.getByRole('button', { name: 'Continue draft' }).click();
  await expect(drawer.getByLabel(/Material/)).toBeChecked();
  await drawer.getByRole('switch', { name: 'Notify people' }).click();
  await drawer.getByRole('button', { name: 'Publish v2' }).click();
  await expect(page.getByText('v2 · current')).toBeVisible();

  // The viewer is emailed and asked to re-read; "See what changed" shows the text diff.
  const notice = await waitForEmail(viewerEmail, /Please re-read: Remote Work Policy \(v2\)/);
  expect(notice.text).toContain('Stipend raised to 750');
  await viewer.reload();
  await expect(
    viewer.getByText('This guideline changed since you last acknowledged it'),
  ).toBeVisible();
  await viewer.getByRole('link', { name: 'See what changed' }).click();
  await expect(viewer.getByRole('heading', { name: 'Compare versions' })).toBeVisible();
  await expect(viewer.getByText('Annual home-office safety check').first()).toBeVisible();
  await viewer.goBack();
  await viewer.getByRole('button', { name: 'I have read v2' }).click();
  await expect(viewer.getByText(/You acknowledged v2/)).toBeVisible();

  // History keeps both versions.
  await page.goto(page.url().split('?')[0] + '?tab=versions');
  await expect(page.getByText('Published · current')).toBeVisible();
  await expect(page.getByText('Superseded')).toBeVisible();
  await viewerContext.close();
});

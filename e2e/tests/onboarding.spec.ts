/**
 * Golden path 1: register a company → publish a guideline → invite a teammate by email → they accept,
 * read and acknowledge it. Runs at desktop and phone width.
 */
import { expect, test } from '@playwright/test';
import { acceptInvite, invite, publishGuideline, signUp, unique } from '../support/app';
import { linkIn, waitForEmail } from '../support/mail';

test('register → invite → accept → read → acknowledge @mobile', async ({
  browser,
  page,
}, testInfo) => {
  const id = unique('acme');
  const adminEmail = `alex.${id}@example.test`;
  const viewerEmail = `nina.${id}@example.test`;
  const isMobile = testInfo.project.name === 'mobile';

  await signUp(page, `Acme ${id}`, 'Alex Morgan', adminEmail);
  // A brand-new company is guided to its first steps.
  await expect(page.getByText("Let's set up your company's guidelines")).toBeVisible();

  if (isMobile) {
    // Admin setup happens on a desktop; the invitee uses a phone (this project's viewport).
    const desktop = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: await page.context().storageState(),
    });
    const admin = await desktop.newPage();
    await publishGuideline(admin, 'Code of Conduct', '# Code of Conduct\n\nBe kind.\n');
    await invite(admin, viewerEmail, 'Viewer');
    await desktop.close();
  } else {
    await publishGuideline(page, 'Code of Conduct', '# Code of Conduct\n\nBe kind.\n');
    await invite(page, viewerEmail, 'Viewer');
    await expect(page.getByText(viewerEmail, { exact: true })).toBeVisible();
  }

  // The invitation arrives by email (Mailpit in CI), from the company, replying to the inviter.
  const email = await waitForEmail(viewerEmail, /Alex Morgan invited you to join Acme/);
  expect(email.replyTo).toContain(adminEmail);
  const path = linkIn(email, /http:\/\/localhost:\d+\/invite\/[A-Za-z0-9_-]+/);

  // The invitee joins in a separate browser session.
  const inviteeContext = await browser.newContext(testInfo.project.use);
  const invitee = await inviteeContext.newPage();
  await acceptInvite(invitee, path, 'Nina Petrova');

  // Home asks them to read the guideline; they open it and acknowledge.
  await expect(invitee.getByText('Needs your acknowledgment')).toBeVisible();
  await invitee.getByRole('link', { name: /Review & acknowledge Code of Conduct/ }).click();
  await expect(invitee.getByRole('heading', { level: 1, name: 'Code of Conduct' })).toBeVisible();
  // Viewers can't change anything.
  await expect(invitee.getByRole('button', { name: 'New version' })).toHaveCount(0);
  await invitee.getByRole('button', { name: 'I have read v1' }).click();
  await expect(invitee.getByText(/You acknowledged v1/)).toBeVisible();

  // The invitation link can't be used twice.
  const again = await browser.newContext(testInfo.project.use);
  const second = await again.newPage();
  await second.goto(path);
  await expect(second.getByText("You've already joined")).toBeVisible();
  await again.close();
  await inviteeContext.close();
});

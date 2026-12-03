import { describe, expect, it } from 'vitest';
import {
  guidelineChangeEmail,
  invitationEmail,
  passwordResetEmail,
  roleChangedEmail,
} from '../templates.js';

const expiresAt = new Date('2026-12-08T10:00:00.000Z');

describe('invitation email (mock 14)', () => {
  const email = invitationEmail({
    companyName: 'Acme Inc',
    inviterName: 'Alex Morgan',
    inviterEmail: 'alex@acme.com',
    role: 'viewer',
    message: 'Welcome aboard! Please review the guidelines in your first week.',
    acceptUrl: 'https://app.example.test/invite/abc123',
    expiresAt,
  });

  it('names a person and the company, and replies go to the inviter', () => {
    expect(email.subject).toBe('Alex Morgan invited you to join Acme Inc');
    expect(email.replyTo).toBe('alex@acme.com');
    expect(email.fromName).toBe('Acme Inc via CRM Builder');
  });

  it('has a plain-text part with the link, role and expiry', () => {
    expect(email.text).toMatchInlineSnapshot(`
      "Alex Morgan invited you to join Acme Inc on CRM Builder as a Viewer.
      You'll be able to read and acknowledge the company's guidelines.

      "Welcome aboard! Please review the guidelines in your first week."
      - Alex Morgan

      Accept: https://app.example.test/invite/abc123
      Expires 8 Dec 2026. Single use.

      Didn't expect this? You can ignore this email. No account is created until you accept."
    `);
  });

  it('renders the HTML part (600px table layout, one call to action)', () => {
    expect(email.html).toContain('width="600"');
    expect(email.html.match(/Accept invitation/g)).toHaveLength(1);
    expect(email.html).toContain('href="https://app.example.test/invite/abc123"');
    expect(email.html).toMatchSnapshot();
  });

  it('escapes everything people can type', () => {
    const evil = invitationEmail({
      companyName: '<img src=x onerror=alert(1)>',
      inviterName: 'Eve "the admin"',
      inviterEmail: 'eve@acme.com',
      role: 'admin',
      message: '<script>alert(1)</script>',
      acceptUrl: 'https://app.example.test/invite/t"><script>',
      expiresAt,
    });
    expect(evil.html).not.toContain('<script>');
    expect(evil.html).not.toContain('<img src=x');
    expect(evil.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(evil.html).toContain('Eve &quot;the admin&quot;');
    expect(evil.text).toContain('as an Admin');
  });
});

describe('password reset email', () => {
  it('explains who asked and links to the reset page', () => {
    const email = passwordResetEmail({
      companyName: 'Acme Inc',
      name: 'Priya Shah',
      resetUrl: 'https://app.example.test/reset-password?token=abc',
      expiresInMinutes: 60,
      requestedBy: 'Alex Morgan',
    });
    expect(email.subject).toBe('Reset your CRM Builder password');
    expect(email.text).toContain('Alex Morgan sent you a link to set a new password for Acme Inc');
    expect(email.text).toContain('https://app.example.test/reset-password?token=abc');
    expect(email.html).toContain('expires in 60 minutes');
  });
});

describe('guideline change email', () => {
  it('asks people to re-read a material change, with the change note and due date', () => {
    const email = guidelineChangeEmail({
      companyName: 'Acme Inc',
      recipientName: 'Priya',
      guidelineTitle: 'Data Protection Policy',
      versionNumber: 3,
      changeType: 'material',
      changeSummary: 'Retention reduced from 36 to 24 months',
      publisherName: 'Sam Lee',
      dueAt: new Date('2026-12-20T00:00:00.000Z'),
      url: 'https://app.example.test/company/guidelines/5',
    });
    expect(email.subject).toBe('Please re-read: Data Protection Policy (v3)');
    expect(email.text).toContain('acknowledge it by 20 Dec 2026');
    expect(email.text).toContain('What changed in v3: "Retention reduced from 36 to 24 months"');
  });

  it('announces a new guideline', () => {
    const email = guidelineChangeEmail({
      companyName: 'Acme Inc',
      recipientName: 'Priya',
      guidelineTitle: 'Travel',
      versionNumber: 1,
      changeType: 'initial',
      publisherName: 'Sam Lee',
      url: 'https://app.example.test/company/guidelines/9',
    });
    expect(email.subject).toBe('New guideline to acknowledge: Travel');
    expect(email.html).toContain('Read the guideline');
  });
});

describe('role changed email', () => {
  it('tells people their new role and what it allows, with the right article', () => {
    const email = roleChangedEmail({
      companyName: 'Acme Inc',
      recipientName: 'Priya',
      changedBy: 'Alex Morgan',
      role: 'editor',
      url: 'https://app.example.test',
    });
    expect(email.subject).toBe('Your role in Acme Inc is now Editor');
    expect(email.html).toContain('You’re now an Editor');
    expect(email.text).toContain(
      "You'll be able to add, amend and publish the company's guidelines.",
    );
  });
});

import type { Role } from '../../auth/permissions.js';

/**
 * Transactional email templates (docs/roadmap/README.md §3.5, mock 14). Kept in the codebase and
 * snapshot-tested, so copy is versioned with the app. Every template returns an HTML part
 * (600px table layout, inline CSS) and a plain-text part. All interpolated values are escaped.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  fromName?: string | null;
  toName?: string | null;
}

const BRAND = 'CRM Builder';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const e = escapeHtml;

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
};

const ROLE_ABILITIES: Record<Role, string> = {
  admin: "You'll be able to manage the team, categories and all of the company's guidelines.",
  editor: "You'll be able to add, amend and publish the company's guidelines.",
  viewer: "You'll be able to read and acknowledge the company's guidelines.",
};

function layout({
  companyName,
  body,
  footer,
}: {
  companyName: string;
  body: string;
  footer: string;
}): string {
  const initial = e((companyName.trim()[0] ?? 'C').toUpperCase());
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
</head>
<body style="margin:0;padding:0;background:#f1f3f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2329;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f6;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
<tr><td align="center" style="padding-bottom:16px;">
<span style="display:inline-block;width:32px;height:32px;line-height:32px;border-radius:8px;background:#4f46e5;color:#ffffff;font-weight:700;text-align:center;vertical-align:middle;">${initial}</span>
<span style="font-size:17px;font-weight:700;vertical-align:middle;padding-left:8px;">${e(companyName)}</span>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid #e3e6eb;border-radius:12px;padding:36px 40px;">
${body}
</td></tr>
<tr><td align="center" style="padding:20px 24px;font-size:13px;line-height:20px;color:#6b7280;">${footer}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function button(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:24px auto;"><tr><td style="border-radius:8px;background:#2d54e6;">
<a href="${e(url)}" style="display:inline-block;padding:12px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${e(label)}</a>
</td></tr></table>`;
}

function quote(text: string, by: string): string {
  return `<div style="margin:20px 0;padding:12px 16px;border-left:3px solid #aab8f5;background:#f6f7fb;border-radius:4px;">
<div style="font-size:15px;line-height:22px;color:#374151;">“${e(text)}”</div>
<div style="font-size:13px;color:#6b7280;padding-top:4px;">${e(by)}</div>
</div>`;
}

const paragraph = (html: string) =>
  `<p style="margin:0 0 12px;font-size:16px;line-height:24px;">${html}</p>`;
const small = (html: string) =>
  `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${html}</p>`;

export interface InvitationEmailParams {
  companyName: string;
  inviterName: string;
  inviterEmail: string;
  role: Role;
  message?: string | null;
  acceptUrl: string;
  expiresAt: Date;
  /** Groups they'll join (M5), e.g. ["Engineering"]. */
  groups?: string[];
}

function groupPhrase(groups: string[] | undefined): string {
  if (!groups?.length) return '';
  const names =
    groups.length === 1 ? groups[0] : `${groups.slice(0, -1).join(', ')} and ${groups.at(-1)}`;
  return ` in the ${names} group${groups.length === 1 ? '' : 's'}`;
}

export function invitationEmail(p: InvitationEmailParams): RenderedEmail {
  const roleLabel = ROLE_LABELS[p.role];
  const inGroups = groupPhrase(p.groups);
  const expires = formatDate(p.expiresAt);
  const html = layout({
    companyName: p.companyName,
    body: `<h1 style="margin:0 0 16px;font-size:26px;line-height:34px;">You’re invited to join <span style="color:#2d54e6;">${e(p.companyName)}</span> on ${BRAND}</h1>
${paragraph(`${e(p.inviterName)} (${e(p.inviterEmail)}) has invited you as ${p.role === 'viewer' ? 'a' : 'an'} <strong>${roleLabel}</strong>${e(inGroups)}. ${e(ROLE_ABILITIES[p.role])}`)}
${p.message ? quote(p.message, p.inviterName) : ''}
${button(p.acceptUrl, 'Accept invitation')}
${small(`This invitation expires on <strong>${e(expires)}</strong> and can only be used once. If the button doesn’t work, paste this link into your browser:<br><a href="${e(p.acceptUrl)}" style="color:#2d54e6;word-break:break-all;">${e(p.acceptUrl)}</a>`)}`,
    footer: `Didn’t expect this? You can safely ignore this email. No account is created until you accept.<br>${BRAND} · sent on behalf of ${e(p.companyName)}`,
  });
  const text = [
    `${p.inviterName} invited you to join ${p.companyName} on ${BRAND} as ${p.role === 'viewer' ? 'a' : 'an'} ${roleLabel}${inGroups}.`,
    ROLE_ABILITIES[p.role],
    ...(p.message ? ['', `"${p.message}"`, `- ${p.inviterName}`] : []),
    '',
    `Accept: ${p.acceptUrl}`,
    `Expires ${expires}. Single use.`,
    '',
    "Didn't expect this? You can ignore this email. No account is created until you accept.",
  ].join('\n');
  return {
    subject: `${p.inviterName} invited you to join ${p.companyName}`,
    html,
    text,
    replyTo: p.inviterEmail,
    fromName: `${p.companyName} via ${BRAND}`,
  };
}

export interface PasswordResetEmailParams {
  companyName: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
  /** Set when an Admin sent the reset from the Team page. */
  requestedBy?: string | null;
}

export function passwordResetEmail(p: PasswordResetEmailParams): RenderedEmail {
  const reason = p.requestedBy
    ? `${p.requestedBy} sent you a link to set a new password for ${p.companyName} on ${BRAND}.`
    : `Someone (hopefully you) asked to reset your ${BRAND} password for ${p.companyName}.`;
  const html = layout({
    companyName: p.companyName,
    body: `<h1 style="margin:0 0 16px;font-size:24px;line-height:32px;">Set a new password</h1>
${paragraph(`Hi ${e(p.name)},`)}
${paragraph(e(reason))}
${button(p.resetUrl, 'Choose a new password')}
${small(`The link works once and expires in ${p.expiresInMinutes} minutes. If the button doesn’t work, paste this link into your browser:<br><a href="${e(p.resetUrl)}" style="color:#2d54e6;word-break:break-all;">${e(p.resetUrl)}</a>`)}`,
    footer: `If you didn’t ask for this, you can ignore this email; your password won’t change.<br>${BRAND} · ${e(p.companyName)}`,
  });
  const text = [
    `Hi ${p.name},`,
    '',
    reason,
    '',
    `Choose a new password: ${p.resetUrl}`,
    `The link works once and expires in ${p.expiresInMinutes} minutes.`,
    '',
    "If you didn't ask for this, ignore this email; your password won't change.",
  ].join('\n');
  return { subject: `Reset your ${BRAND} password`, html, text, toName: p.name };
}

export interface GuidelineChangeEmailParams {
  companyName: string;
  recipientName: string;
  guidelineTitle: string;
  versionNumber: number;
  /** 'initial' for a newly published guideline, 'material' for a change everyone must re-read. */
  changeType: 'initial' | 'material';
  changeSummary?: string | null;
  publisherName: string;
  dueAt?: Date | null;
  url: string;
}

export function guidelineChangeEmail(p: GuidelineChangeEmailParams): RenderedEmail {
  const isNew = p.changeType === 'initial';
  const due = p.dueAt ? formatDate(p.dueAt) : null;
  const headline = isNew ? `New guideline: ${p.guidelineTitle}` : `${p.guidelineTitle} has changed`;
  const lead = isNew
    ? `${p.publisherName} published a new guideline at ${p.companyName}. Please read it and acknowledge it${due ? ` by ${due}` : ''}.`
    : `${p.publisherName} published version ${p.versionNumber} with changes everyone needs to read. Please review what changed and acknowledge it${due ? ` by ${due}` : ''}.`;
  const html = layout({
    companyName: p.companyName,
    body: `<h1 style="margin:0 0 16px;font-size:24px;line-height:32px;">${e(headline)}</h1>
${paragraph(`Hi ${e(p.recipientName)},`)}
${paragraph(e(lead))}
${p.changeSummary && !isNew ? quote(p.changeSummary, `What changed in v${p.versionNumber}`) : ''}
${button(p.url, isNew ? 'Read the guideline' : 'See what changed')}`,
    footer: `You’re receiving this because you’re a member of ${e(p.companyName)} on ${BRAND}.`,
  });
  const text = [
    `Hi ${p.recipientName},`,
    '',
    lead,
    ...(p.changeSummary && !isNew
      ? ['', `What changed in v${p.versionNumber}: "${p.changeSummary}"`]
      : []),
    '',
    `${isNew ? 'Read it' : 'See what changed'}: ${p.url}`,
  ].join('\n');
  return {
    subject: isNew
      ? `New guideline to acknowledge: ${p.guidelineTitle}`
      : `Please re-read: ${p.guidelineTitle} (v${p.versionNumber})`,
    html,
    text,
    toName: p.recipientName,
    fromName: `${p.companyName} via ${BRAND}`,
  };
}

export interface RoleChangedEmailParams {
  companyName: string;
  recipientName: string;
  changedBy: string;
  role: Role;
  url: string;
}

export function roleChangedEmail(p: RoleChangedEmailParams): RenderedEmail {
  const label = ROLE_LABELS[p.role];
  const article = p.role === 'viewer' ? 'a' : 'an';
  const html = layout({
    companyName: p.companyName,
    body: `<h1 style="margin:0 0 16px;font-size:24px;line-height:32px;">You’re now ${article} ${label}</h1>
${paragraph(`Hi ${e(p.recipientName)},`)}
${paragraph(`${e(p.changedBy)} changed your role in ${e(p.companyName)} to <strong>${label}</strong>. ${e(ROLE_ABILITIES[p.role])}`)}
${button(p.url, `Open ${p.companyName}`)}`,
    footer: `Questions about your access? Reply to this email or ask an admin at ${e(p.companyName)}.`,
  });
  const text = [
    `Hi ${p.recipientName},`,
    '',
    `${p.changedBy} changed your role in ${p.companyName} to ${label}.`,
    ROLE_ABILITIES[p.role],
    '',
    `Open ${p.companyName}: ${p.url}`,
  ].join('\n');
  return {
    subject: `Your role in ${p.companyName} is now ${label}`,
    html,
    text,
    toName: p.recipientName,
    fromName: `${p.companyName} via ${BRAND}`,
  };
}

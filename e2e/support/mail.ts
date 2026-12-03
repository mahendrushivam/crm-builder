import { expect } from '@playwright/test';
import { MAILPIT_URL } from './env';

interface Summary {
  ID: string;
  To: Array<{ Address: string }>;
  Subject: string;
}

export interface Email {
  subject: string;
  text: string;
  html: string;
  replyTo: string[];
}

/** Waits for the newest email to `to` (via Mailpit's API) whose subject matches. */
export async function waitForEmail(to: string, subject: RegExp): Promise<Email> {
  let found: Summary | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(`${MAILPIT_URL}/api/v1/messages`);
        const body = (await res.json()) as { messages: Summary[] };
        found = body.messages.find(
          (m) =>
            m.To.some((t) => t.Address.toLowerCase() === to.toLowerCase()) &&
            subject.test(m.Subject),
        );
        return Boolean(found);
      },
      {
        message: `email to ${to} matching ${subject}`,
        timeout: 20_000,
        intervals: [250, 500, 1000],
      },
    )
    .toBe(true);
  const res = await fetch(`${MAILPIT_URL}/api/v1/message/${found!.ID}`);
  const message = (await res.json()) as {
    Subject: string;
    Text: string;
    HTML: string;
    ReplyTo?: Array<{ Address: string }>;
  };
  return {
    subject: message.Subject,
    text: message.Text,
    html: message.HTML,
    replyTo: (message.ReplyTo ?? []).map((r) => r.Address),
  };
}

/** The first app link in an email body, as a path ("/invite/abc…"). */
export function linkIn(email: Email, pattern: RegExp): string {
  const match = pattern.exec(email.text);
  if (!match) throw new Error(`No link matching ${pattern} in:\n${email.text}`);
  return new URL(match[0]).pathname + new URL(match[0]).search;
}

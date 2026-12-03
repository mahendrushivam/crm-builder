import { describe, expect, it, vi } from 'vitest';
import {
  BrevoTransport,
  MailpitTransport,
  PermanentMailError,
  normalizeMessageId,
} from '../transport.js';

const email = {
  to: 'nina@acme.test',
  toName: 'Nina',
  subject: 'Alex invited you',
  html: '<p>Hi</p>',
  text: 'Hi',
  replyTo: 'alex@acme.test',
  fromName: 'Acme Inc via CRM Builder',
  tags: ['invitation'],
};
const from = { email: 'no-reply@crm.test', name: 'CRM Builder' };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(
    async (..._args: Parameters<typeof fetch>) => new Response(JSON.stringify(body), { status }),
  );
}

describe('BrevoTransport', () => {
  it('calls the transactional API with the key header and returns the message id', async () => {
    const fetchImpl = fakeFetch(201, { messageId: '<202612081000.123@smtp-relay.mailin.fr>' });
    const result = await new BrevoTransport('key-123', from, fetchImpl).send(email);

    expect(result.messageId).toBe('202612081000.123@smtp-relay.mailin.fr');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init!.headers as Record<string, string>)['api-key']).toBe('key-123');
    expect(JSON.parse(init!.body as string)).toEqual({
      sender: { email: 'no-reply@crm.test', name: 'Acme Inc via CRM Builder' },
      to: [{ email: 'nina@acme.test', name: 'Nina' }],
      replyTo: { email: 'alex@acme.test' },
      subject: 'Alex invited you',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
      tags: ['invitation'],
    });
  });

  it('treats bad requests as permanent and outages/rate limits as retryable', async () => {
    await expect(
      new BrevoTransport('k', from, fakeFetch(400, { message: 'invalid email' })).send(email),
    ).rejects.toBeInstanceOf(PermanentMailError);
    for (const status of [429, 500, 503, 401]) {
      const error = await new BrevoTransport('k', from, fakeFetch(status, {}))
        .send(email)
        .catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(PermanentMailError);
    }
    await expect(new BrevoTransport('', from, fakeFetch(201, {})).send(email)).rejects.toThrow(
      /BREVO_API_KEY/,
    );
  });
});

describe('MailpitTransport', () => {
  it('uses the Mailpit send API', async () => {
    const fetchImpl = fakeFetch(200, { ID: 'abc' });
    const result = await new MailpitTransport('http://localhost:8025', from, fetchImpl).send(email);
    expect(result.messageId).toBe('abc');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://localhost:8025/api/v1/send');
    expect(JSON.parse(init!.body as string)).toMatchObject({
      From: { Email: 'no-reply@crm.test', Name: 'Acme Inc via CRM Builder' },
      To: [{ Email: 'nina@acme.test', Name: 'Nina' }],
      ReplyTo: [{ Email: 'alex@acme.test' }],
      Subject: 'Alex invited you',
      Text: 'Hi',
      HTML: '<p>Hi</p>',
    });
  });
});

describe('normalizeMessageId', () => {
  it('strips angle brackets and blanks', () => {
    expect(normalizeMessageId('<a@b>')).toBe('a@b');
    expect(normalizeMessageId(' a@b ')).toBe('a@b');
    expect(normalizeMessageId('')).toBeNull();
    expect(normalizeMessageId(undefined)).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { app } from '../../../app.js';
import { db } from '../../../db/index.js';
import { emailOutbox } from '../../../db/schema.js';
import { createCompanyWithUser } from '../../../test/helpers.js';
import { enqueueEmail } from '../../../lib/mail/outbox.js';

const SECRET = 'webhook-secret';

async function sentEmail(messageId = 'msg-1@smtp-relay.mailin.fr') {
  const { company } = await createCompanyWithUser('Acme', 'a@acme.test');
  const id = await enqueueEmail(db, {
    companyId: company.id,
    kind: 'invitation',
    to: 'nina@acme.test',
    message: { subject: 'Hi', html: 'Hi', text: 'Hi' },
  });
  await db
    .update(emailOutbox)
    .set({ status: 'sent', providerMessageId: messageId })
    .where(eq(emailOutbox.id, id));
  return id;
}

const row = async (id: number) =>
  (await db.select().from(emailOutbox).where(eq(emailOutbox.id, id)))[0];
const post = (body: unknown, auth = `Bearer ${SECRET}`) =>
  request(app)
    .post('/api/webhooks/brevo')
    .set('Authorization', auth)
    .send(body as object);

describe('POST /api/webhooks/brevo', () => {
  beforeEach(() => {
    process.env.BREVO_WEBHOOK_SECRET = SECRET;
  });
  afterEach(() => {
    delete process.env.BREVO_WEBHOOK_SECRET;
  });

  it('is disabled without a configured secret and rejects a wrong one', async () => {
    delete process.env.BREVO_WEBHOOK_SECRET;
    expect((await post({ event: 'delivered' })).status).toBe(404);
    process.env.BREVO_WEBHOOK_SECRET = SECRET;
    expect((await post({ event: 'delivered' }, 'Bearer nope')).status).toBe(401);
    expect((await post({ event: 'delivered' }, '')).status).toBe(401);
  });

  it('marks email delivered (matching ids with or without angle brackets), and accepts ?token=', async () => {
    const id = await sentEmail();
    const res = await request(app).post(`/api/webhooks/brevo?token=${SECRET}`).send({
      event: 'delivered',
      'message-id': '<msg-1@smtp-relay.mailin.fr>',
      ts_event: 1796000000,
    });
    expect(res.body).toEqual({ received: 1, updated: 1 });
    expect(await row(id)).toMatchObject({
      status: 'delivered',
      deliveredAt: new Date(1796000000 * 1000),
    });
  });

  it('records bounces with the reason and never moves a final status backwards', async () => {
    const id = await sentEmail();
    await post([
      {
        event: 'hard_bounce',
        'message-id': 'msg-1@smtp-relay.mailin.fr',
        reason: 'domain "acme.con" does not exist',
      },
      { event: 'delivered', 'message-id': 'msg-1@smtp-relay.mailin.fr' },
    ]);
    expect(await row(id)).toMatchObject({
      status: 'bounced',
      lastError: 'Hard bounce: domain "acme.con" does not exist',
    });

    // Replays are harmless.
    await post({
      event: 'hard_bounce',
      'message-id': 'msg-1@smtp-relay.mailin.fr',
      reason: 'again',
    });
    expect((await row(id)).status).toBe('bounced');
  });

  it('maps blocked, spam and soft bounces', async () => {
    const blocked = await sentEmail('b@x');
    await post({ event: 'blocked', 'message-id': 'b@x' });
    expect((await row(blocked)).status).toBe('blocked');

    await db
      .update(emailOutbox)
      .set({ status: 'sent', providerMessageId: 's@x', lastError: null })
      .where(eq(emailOutbox.id, blocked));
    await post({ event: 'soft_bounce', 'message-id': 's@x', reason: 'mailbox full' });
    expect(await row(blocked)).toMatchObject({
      status: 'deferred',
      lastError: 'Soft bounce: mailbox full',
    });
    await post({ event: 'delivered', 'message-id': 's@x' });
    expect(await row(blocked)).toMatchObject({ status: 'delivered', lastError: null });
    await post({ event: 'spam', 'message-id': 's@x' });
    expect((await row(blocked)).status).toBe('complained');
  });

  it('ignores unknown messages and events (still 200, so Brevo does not retry)', async () => {
    await sentEmail();
    expect((await post({ event: 'delivered', 'message-id': 'unknown@x' })).body).toEqual({
      received: 1,
      updated: 0,
    });
    expect(
      (await post({ event: 'opened', 'message-id': 'msg-1@smtp-relay.mailin.fr' })).body,
    ).toEqual({ received: 1, updated: 0 });
    expect((await post('not json')).status).toBe(400);
  });
});

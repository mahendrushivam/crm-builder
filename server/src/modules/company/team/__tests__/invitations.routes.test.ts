/** M4: invitations (docs/roadmap/README.md §3.4; mocks 08, 10, 13). */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq, sql } from 'drizzle-orm';
import { app } from '../../../../app.js';
import { db } from '../../../../db/index.js';
import { auditLogs, emailOutbox, invitations, users } from '../../../../db/schema.js';
import {
  TEST_PASSWORD,
  createCompanyWithUser,
  createUserInCompany,
  deliverQueuedEmail,
  loginAgent,
  mailbox,
} from '../../../../test/helpers.js';
import { applyBrevoEvent } from '../../../webhooks/brevo.webhook.js';

async function setup() {
  const { company, user } = await createCompanyWithUser('Acme Inc', 'alex.morgan@acme.test');
  const admin = await loginAgent('alex.morgan@acme.test');
  return { company, adminUser: user, admin };
}

function tokenFrom(text: string): string {
  const token = /\/invite\/([A-Za-z0-9_-]+)/.exec(text)?.[1];
  if (!token) throw new Error(`No invite link in: ${text}`);
  return token;
}

async function inviteAndGetToken(admin: request.Agent, email: string, role = 'viewer') {
  const res = await admin.post('/api/invitations').send({ emails: [email], role });
  expect(res.body.results[0].status).toBe('invited');
  const sent = await deliverQueuedEmail();
  return tokenFrom(sent[sent.length - 1].text);
}

describe('POST /api/invitations', () => {
  it('invites several people at once and reports a result per address', async () => {
    const { company, admin } = await setup();
    await createUserInCompany(company.id, 'priya@acme.test', 'viewer');
    await createCompanyWithUser('Globex', 'dan@globex.test');

    const res = await admin.post('/api/invitations').send({
      emails: [
        'Nina@Acme.test',
        'omar@acme.test',
        'priya@acme.test',
        'dan@globex.test',
        'not-an-email',
        'nina@acme.test',
      ],
      role: 'editor',
      message: 'Welcome aboard!',
    });
    expect(res.status).toBe(201);
    expect(res.body.invited).toBe(2);
    expect(res.body.results).toEqual([
      { email: 'nina@acme.test', status: 'invited', invitationId: expect.any(Number) },
      { email: 'omar@acme.test', status: 'invited', invitationId: expect.any(Number) },
      {
        email: 'priya@acme.test',
        status: 'already_member',
        message: 'priya@acme.test is already a member of Acme Inc',
      },
      // Neutral: never reveals which company the address belongs to.
      {
        email: 'dan@globex.test',
        status: 'unavailable',
        message: "dan@globex.test can't be invited (it may already be in use)",
      },
      {
        email: 'not-an-email',
        status: 'invalid',
        message: "not-an-email isn't a valid email address",
      },
    ]);

    const again = await admin.post('/api/invitations').send({ emails: ['nina@acme.test'] });
    expect(again.status).toBe(200);
    expect(again.body.results[0].status).toBe('pending');
  });

  it('stores only a hash of the token and queues the email in the outbox', async () => {
    const { admin } = await setup();
    await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test'], role: 'viewer', message: 'Hi <b>Nina</b>' });

    const [queued] = await db.select().from(emailOutbox);
    expect(queued).toMatchObject({
      kind: 'invitation',
      toEmail: 'nina@acme.test',
      status: 'queued',
      relatedType: 'invitation',
    });
    expect(queued.subject).toBe('Alex Morgan invited you to join Acme Inc');

    const [sent] = await deliverQueuedEmail();
    expect(sent.replyTo).toBe('alex.morgan@acme.test');
    expect(sent.fromName).toBe('Acme Inc via CRM Builder');
    expect(sent.html).toContain('Hi &lt;b&gt;Nina&lt;/b&gt;');
    const token = tokenFrom(sent.text);
    expect(sent.text).toContain(`http://app.test/invite/${token}`);

    const [row] = await db.select().from(invitations);
    expect(row.tokenHash).toHaveLength(64);
    expect(row.tokenHash).not.toContain(token);
    // The sent body isn't kept: it contains a live link.
    const [afterSend] = await db.select().from(emailOutbox);
    expect(afterSend).toMatchObject({
      status: 'sent',
      payload: null,
      providerMessageId: expect.any(String),
    });
  });

  it('checks addresses without inviting when dryRun is set', async () => {
    const { admin } = await setup();
    const res = await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test', 'alex.morgan@acme.test'], dryRun: true });
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual([
      'will_invite',
      'already_member',
    ]);
    expect(await db.select().from(invitations)).toHaveLength(0);
  });

  it('returns a link instead of emailing when asked to copy it', async () => {
    const { admin } = await setup();
    const res = await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test'], send: false });
    expect(res.body.inviteUrl).toMatch(/^http:\/\/app\.test\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(await db.select().from(emailOutbox)).toHaveLength(0);
    const lookup = await request(app)
      .get('/api/invitations/lookup')
      .query({ token: res.body.inviteUrl.split('/').pop() });
    expect(lookup.body.status).toBe('pending');
  });

  it('validates input and is Admin-only', async () => {
    const { admin, company } = await setup();
    expect((await admin.post('/api/invitations').send({ emails: [] })).status).toBe(400);
    expect(
      (await admin.post('/api/invitations').send({ emails: ['a@acme.test'], role: 'owner' }))
        .status,
    ).toBe(400);
    expect(
      (
        await admin
          .post('/api/invitations')
          .send({ emails: ['a@acme.test'], message: 'x'.repeat(501) })
      ).status,
    ).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => `p${i}@acme.test`);
    expect((await admin.post('/api/invitations').send({ emails: many })).status).toBe(400);

    await createUserInCompany(company.id, 'jordan@acme.test', 'editor');
    const editor = await loginAgent('jordan@acme.test');
    expect((await editor.post('/api/invitations').send({ emails: ['x@acme.test'] })).status).toBe(
      403,
    );
    expect((await editor.get('/api/invitations')).status).toBe(403);
  });
});

describe('accepting an invitation', () => {
  it('shows the invitation, creates the account with the invited role and signs them in', async () => {
    const { admin } = await setup();
    await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test'], role: 'editor', message: 'Welcome!' });
    const token = tokenFrom((await deliverQueuedEmail())[0].text);

    const lookup = await request(app).get('/api/invitations/lookup').query({ token });
    expect(lookup.body).toMatchObject({
      status: 'pending',
      companyName: 'Acme Inc',
      email: 'nina@acme.test',
      role: 'editor',
      message: 'Welcome!',
      invitedBy: { name: 'Alex Morgan', email: 'alex.morgan@acme.test' },
    });

    const nina = request.agent(app);
    const accepted = await nina
      .post('/api/invitations/accept')
      .send({ token, name: 'Nina Petrova', password: TEST_PASSWORD });
    expect(accepted.status).toBe(201);
    expect(accepted.body).toMatchObject({
      email: 'nina@acme.test',
      name: 'Nina Petrova',
      role: 'editor',
    });
    expect(accepted.body.permissions).toContain('guidelines.create');
    expect((await nina.get('/api/auth/me')).body.email).toBe('nina@acme.test');

    // Single use.
    expect((await request(app).get('/api/invitations/lookup').query({ token })).body).toEqual({
      status: 'accepted',
      companyName: 'Acme Inc',
    });
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token, name: 'X', password: TEST_PASSWORD })
      ).status,
    ).toBe(409);

    const [entry] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'invitation.accepted'));
    expect(entry.metadata).toMatchObject({ email: 'nina@acme.test', role: 'editor' });
    const list = await admin.get('/api/invitations');
    expect(list.body.counts.open).toBe(0);
  });

  it('creates exactly one account when accepted twice at the same time', async () => {
    const { admin } = await setup();
    const token = await inviteAndGetToken(admin, 'nina@acme.test');
    const attempts = await Promise.all(
      [1, 2, 3].map(() =>
        request(app)
          .post('/api/invitations/accept')
          .send({ token, name: 'Nina', password: TEST_PASSWORD }),
      ),
    );
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await db.select().from(users).where(eq(users.email, 'nina@acme.test'))).toHaveLength(1);
  });

  it('requires a name and a real password, and rejects unknown tokens', async () => {
    const { admin } = await setup();
    const token = await inviteAndGetToken(admin, 'nina@acme.test');
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token, name: ' ', password: TEST_PASSWORD })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token, name: 'Nina', password: 'short' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token: 'nope', name: 'Nina', password: TEST_PASSWORD })
      ).status,
    ).toBe(404);
    expect(
      (await request(app).get('/api/invitations/lookup').query({ token: 'nope' })).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get('/api/invitations/lookup')
          .query({ token: { $ne: 1 } })
      ).status,
    ).toBe(400);
  });

  it('rejects expired invitations; inviting the same address again renews it', async () => {
    const { admin } = await setup();
    const token = await inviteAndGetToken(admin, 'nina@acme.test');
    await db.update(invitations).set({ expiresAt: sql`now() - interval '1 minute'` });

    expect((await request(app).get('/api/invitations/lookup').query({ token })).body.status).toBe(
      'expired',
    );
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token, name: 'Nina', password: TEST_PASSWORD })
      ).status,
    ).toBe(410);
    expect(
      (await admin.get('/api/invitations').query({ filter: 'expired' })).body.items,
    ).toHaveLength(1);

    const renewed = await admin.post('/api/invitations').send({ emails: ['nina@acme.test'] });
    expect(renewed.body.results[0].status).toBe('invited');
    expect(await db.select().from(invitations)).toHaveLength(1);
    const fresh = tokenFrom((await deliverQueuedEmail()).at(-1)!.text);
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token: fresh, name: 'Nina', password: TEST_PASSWORD })
      ).status,
    ).toBe(201);
  });

  it('lets the invitee decline', async () => {
    const { admin } = await setup();
    const token = await inviteAndGetToken(admin, 'nina@acme.test');
    expect((await request(app).post('/api/invitations/decline').send({ token })).status).toBe(204);
    expect((await request(app).get('/api/invitations/lookup').query({ token })).body.status).toBe(
      'declined',
    );
    expect(
      (await admin.get('/api/invitations').query({ filter: 'revoked' })).body.items[0],
    ).toMatchObject({
      email: 'nina@acme.test',
      state: 'declined',
    });
  });
});

describe('managing pending invitations (mock 13)', () => {
  it('lists invitations with who invited them and their delivery status', async () => {
    const { admin } = await setup();
    await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test', 'dana@acme.con'], role: 'viewer' });

    let list = await admin.get('/api/invitations');
    expect(list.body.counts).toEqual({ open: 2, attention: 0, expired: 0, revoked: 0 });
    expect(list.body.items[0]).toMatchObject({
      state: 'pending',
      role: 'viewer',
      invitedBy: { name: 'Alex Morgan' },
      delivery: { status: 'queued', attempts: 0, maxAttempts: 5 },
      resendsLeft: 3,
    });

    await deliverQueuedEmail();
    const [nina, dana] = await db.select().from(emailOutbox).orderBy(emailOutbox.id);
    await applyBrevoEvent({ event: 'delivered', 'message-id': nina.providerMessageId });
    await applyBrevoEvent({
      event: 'hard_bounce',
      'message-id': dana.providerMessageId,
      reason: 'domain does not exist',
    });

    list = await admin.get('/api/invitations');
    const byEmail = Object.fromEntries(list.body.items.map((i: { email: string }) => [i.email, i]));
    expect(byEmail['nina@acme.test'].delivery.status).toBe('delivered');
    expect(byEmail['dana@acme.con'].delivery).toMatchObject({
      status: 'bounced',
      lastError: 'Hard bounce: domain does not exist',
    });
    expect(list.body.counts.attention).toBe(1);
    expect(
      (await admin.get('/api/invitations').query({ filter: 'attention' })).body.items.map(
        (i: { email: string }) => i.email,
      ),
    ).toEqual(['dana@acme.con']);
  });

  it('fix & resend: corrects the address and issues a new link (the old one stops working)', async () => {
    const { admin } = await setup();
    const oldToken = await inviteAndGetToken(admin, 'dana@acme.con');
    const [inv] = await db.select().from(invitations);

    const res = await admin
      .post(`/api/invitations/${inv.id}/resend`)
      .send({ email: 'dana@acme.test' });
    expect(res.status).toBe(202);
    const sent = await deliverQueuedEmail();
    expect(sent.at(-1)!.to).toBe('dana@acme.test');
    const newToken = tokenFrom(sent.at(-1)!.text);

    expect(
      (await request(app).get('/api/invitations/lookup').query({ token: oldToken })).status,
    ).toBe(404);
    expect(
      (await request(app).get('/api/invitations/lookup').query({ token: newToken })).body.email,
    ).toBe('dana@acme.test');
    const [entry] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'invitation.resent'));
    expect(entry.metadata).toEqual({ email: 'dana@acme.test', previousEmail: 'dana@acme.con' });
  });

  it('limits resends to 3 per invitation per day', async () => {
    const { admin } = await setup();
    await inviteAndGetToken(admin, 'nina@acme.test');
    const [inv] = await db.select().from(invitations);
    for (let i = 0; i < 3; i++)
      expect((await admin.post(`/api/invitations/${inv.id}/resend`)).status).toBe(202);
    expect((await admin.post(`/api/invitations/${inv.id}/resend`)).status).toBe(429);
    expect((await admin.get('/api/invitations')).body.items[0].resendsLeft).toBe(0);
  });

  it("won't resend to an address that can't be invited", async () => {
    const { admin, company } = await setup();
    await createUserInCompany(company.id, 'priya@acme.test', 'viewer');
    await inviteAndGetToken(admin, 'nina@acme.test');
    const [inv] = await db.select().from(invitations);
    const res = await admin
      .post(`/api/invitations/${inv.id}/resend`)
      .send({ email: 'priya@acme.test' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('priya@acme.test is already a member of Acme Inc');
  });

  it('copies a fresh link for an existing invitation', async () => {
    const { admin } = await setup();
    const oldToken = await inviteAndGetToken(admin, 'nina@acme.test');
    const [inv] = await db.select().from(invitations);
    const res = await admin.post(`/api/invitations/${inv.id}/link`);
    expect(res.body.inviteUrl).toMatch(/\/invite\//);
    expect(
      (await request(app).get('/api/invitations/lookup').query({ token: oldToken })).status,
    ).toBe(404);
  });

  it('revokes: the link stops working, and the address can be invited again', async () => {
    const { admin } = await setup();
    const token = await inviteAndGetToken(admin, 'nina@acme.test');
    const [inv] = await db.select().from(invitations);

    expect((await admin.delete(`/api/invitations/${inv.id}`)).status).toBe(204);
    expect((await request(app).get('/api/invitations/lookup').query({ token })).body.status).toBe(
      'revoked',
    );
    expect(
      (
        await request(app)
          .post('/api/invitations/accept')
          .send({ token, name: 'Nina', password: TEST_PASSWORD })
      ).status,
    ).toBe(410);
    expect((await admin.post(`/api/invitations/${inv.id}/resend`)).status).toBe(409);
    expect(
      (await admin.post('/api/invitations').send({ emails: ['nina@acme.test'] })).body.results[0]
        .status,
    ).toBe('invited');
  });

  it('keeps other companies out', async () => {
    const { admin } = await setup();
    await inviteAndGetToken(admin, 'nina@acme.test');
    const [inv] = await db.select().from(invitations);
    await createCompanyWithUser('Globex', 'g@globex.test');
    const other = await loginAgent('g@globex.test');
    expect((await other.get('/api/invitations')).body.items).toHaveLength(0);
    expect((await other.post(`/api/invitations/${inv.id}/resend`)).status).toBe(404);
    expect((await other.delete(`/api/invitations/${inv.id}`)).status).toBe(404);
    // And Globex can't invite someone with an open Acme invitation (one company per email).
    expect(
      (await other.post('/api/invitations').send({ emails: ['nina@acme.test'] })).body.results[0]
        .status,
    ).toBe('unavailable');
  });

  it('queues the email even when the provider is down, and sends it on recovery', async () => {
    const { admin } = await setup();
    mailbox().failNext(new Error('Brevo returned 503'));
    await admin.post('/api/invitations').send({ emails: ['nina@acme.test'] });
    expect(await deliverQueuedEmail()).toHaveLength(0);

    let [row] = await db.select().from(emailOutbox);
    expect(row).toMatchObject({ status: 'queued', attempts: 1, lastError: 'Brevo returned 503' });
    const list = await admin.get('/api/invitations');
    expect(list.body.items[0].delivery).toMatchObject({
      status: 'queued',
      attempts: 1,
      nextAttemptAt: expect.any(String),
    });
    expect(list.body.counts.attention).toBe(1);

    await db.update(emailOutbox).set({ nextAttemptAt: new Date(Date.now() - 1000) });
    expect(await deliverQueuedEmail()).toHaveLength(1);
    [row] = await db.select().from(emailOutbox);
    expect(row.status).toBe('sent');
  });
});

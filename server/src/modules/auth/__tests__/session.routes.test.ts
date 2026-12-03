/** M4: sessions carry a version; deactivation and password changes end them. Names on profiles. */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { app } from '../../../app.js';
import { db } from '../../../db/index.js';
import { users } from '../../../db/schema.js';
import { LAST_ACTIVE_THROTTLE_MS } from '../../../middleware/auth.js';
import {
  TEST_PASSWORD,
  createCompanyWithUser,
  createUserInCompany,
  deliverQueuedEmail,
  loginAgent,
} from '../../../test/helpers.js';

describe('session versions', () => {
  it('accepts tokens issued before M4 (no sv) until the session version changes', async () => {
    const { user } = await createCompanyWithUser('Acme', 'a@acme.test');
    const legacy = jwt.sign(
      { id: user.id, companyId: user.companyId, role: 'admin' },
      process.env.JWT_SECRET!,
    );
    const cookie = `token=${legacy}`;
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(200);

    await db.update(users).set({ sessionVersion: 1 }).where(eq(users.id, user.id));
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']?.[0]).toMatch(/token=;/);
  });

  it('changing your password signs out other sessions but keeps this one', async () => {
    await createCompanyWithUser('Acme', 'a@acme.test');
    const laptop = await loginAgent('a@acme.test');
    const phone = await loginAgent('a@acme.test');

    const res = await laptop
      .patch('/api/auth/me')
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'another-password' });
    expect(res.status).toBe(200);
    expect((await laptop.get('/api/auth/me')).status).toBe(200);
    expect((await phone.get('/api/auth/me')).status).toBe(401);
  });

  it('records when someone was last active, at most every few minutes', async () => {
    const { company } = await createCompanyWithUser('Acme', 'a@acme.test');
    const person = await createUserInCompany(company.id, 'b@acme.test', 'viewer');
    const agent = await loginAgent('b@acme.test');
    const lastActive = async () =>
      (await db.select().from(users).where(eq(users.id, person.id)))[0].lastActiveAt!;

    const afterLogin = await lastActive();
    expect(afterLogin).toBeInstanceOf(Date);
    await agent.get('/api/auth/me');
    expect((await lastActive()).getTime()).toBe(afterLogin.getTime());

    const stale = new Date(Date.now() - LAST_ACTIVE_THROTTLE_MS - 1000);
    await db.update(users).set({ lastActiveAt: stale }).where(eq(users.id, person.id));
    await agent.get('/api/auth/me');
    expect((await lastActive()).getTime()).toBeGreaterThan(stale.getTime());
  });
});

describe('profile name', () => {
  it('can be set at signup and changed without a password', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/api/auth/register').send({
      companyName: 'Acme',
      email: 'alex@acme.test',
      password: TEST_PASSWORD,
      name: 'Alex Morgan',
    });
    expect(signup.body).toMatchObject({ name: 'Alex Morgan', role: 'admin' });

    const res = await agent.patch('/api/auth/me').send({ name: 'Alex M.' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Alex M.');
    expect((await agent.patch('/api/auth/me').send({ name: 'x'.repeat(121) })).status).toBe(400);
    // Email changes still need the current password.
    expect((await agent.patch('/api/auth/me').send({ email: 'new@acme.test' })).status).toBe(400);
  });
});

describe('forgot password', () => {
  it('emails a reset link through the outbox (and only for active accounts)', async () => {
    const { company } = await createCompanyWithUser('Acme', 'a@acme.test');
    await createUserInCompany(company.id, 'gone@acme.test', 'viewer');
    await db.update(users).set({ status: 'deactivated' }).where(eq(users.email, 'gone@acme.test'));

    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'a@acme.test' });
    expect(res.status).toBe(200);
    const [email] = await deliverQueuedEmail();
    expect(email.to).toBe('a@acme.test');
    expect(email.text).toContain(`http://app.test/reset-password?token=${res.body.token}`);

    const gone = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'gone@acme.test' });
    expect(gone.body.token).toBeUndefined();
    expect(await deliverQueuedEmail()).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import { createCompanyWithUser, loginAgent, TEST_PASSWORD } from '../../../test/helpers.js';

describe('self-service profile updates', () => {
  it('updates the email with the correct current password', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent
      .patch('/api/auth/me')
      .send({ email: 'new-email@acme.test', currentPassword: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.email).toBe('new-email@acme.test');
  });

  it('updates the password with the correct current password', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent
      .patch('/api/auth/me')
      .send({ newPassword: 'brand-new-password', currentPassword: TEST_PASSWORD });

    expect(res.status).toBe(200);

    const loginRes = await agent
      .post('/api/auth/login')
      .send({ email: 'user@acme.test', password: 'brand-new-password' });
    expect(loginRes.status).toBe(200);
  });

  it('rejects an incorrect current password', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent
      .patch('/api/auth/me')
      .send({ newPassword: 'brand-new-password', currentPassword: 'wrong-password' });

    expect(res.status).toBe(401);
  });

  it('rejects a duplicate email', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    await createCompanyWithUser('Other Co', 'taken@other.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent
      .patch('/api/auth/me')
      .send({ email: 'taken@other.test', currentPassword: TEST_PASSWORD });

    expect(res.status).toBe(409);
  });

  it('rejects a request with no changes', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent.patch('/api/auth/me').send({ currentPassword: TEST_PASSWORD });

    expect(res.status).toBe(400);
  });
});

import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../../app.js';
import { createCompanyWithUser, loginAgent, TEST_PASSWORD } from '../../../test/helpers.js';

describe('auth routes', () => {
  it('logs in with correct credentials and sets a cookie', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@acme.test', password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: 'user@acme.test', role: 'admin' });
    expect(res.headers['set-cookie']?.[0]).toMatch(/token=/);
  });

  it('rejects an incorrect password', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@acme.test', password: 'wrong-password' });

    expect(res.status).toBe(401);
  });

  it('rejects an unknown email', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@acme.test', password: TEST_PASSWORD });

    expect(res.status).toBe(401);
  });

  it('returns the current user for /me with a valid cookie', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const res = await agent.get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body.email).toBe('user@acme.test');
  });

  it('rejects /me without a cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('clears the cookie on logout', async () => {
    await createCompanyWithUser('Acme', 'user@acme.test');
    const agent = await loginAgent('user@acme.test');

    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(204);

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(401);
  });

  describe('register', () => {
    it('creates a new company and admin user, and logs them in', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ companyName: 'New Co', email: 'founder@new.test', password: 'password123' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ email: 'founder@new.test', role: 'admin' });
      expect(res.headers['set-cookie']?.[0]).toMatch(/token=/);
    });

    it('rejects a duplicate email', async () => {
      await createCompanyWithUser('Acme', 'dup@acme.test');

      const res = await request(app)
        .post('/api/auth/register')
        .send({ companyName: 'New Co', email: 'dup@acme.test', password: 'password123' });

      expect(res.status).toBe(409);
    });

    it('rejects a short password', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ companyName: 'New Co', email: 'short@new.test', password: 'short' });

      expect(res.status).toBe(400);
    });

    it('rejects a missing field', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'nocompany@new.test', password: 'password123' });

      expect(res.status).toBe(400);
    });
  });

  describe('forgot-password / reset-password', () => {
    it('issues a reset token for a known email and allows resetting the password', async () => {
      await createCompanyWithUser('Acme', 'user@acme.test');

      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'user@acme.test' });

      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.token).toBeDefined();

      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: forgotRes.body.token, password: 'brand-new-password' });

      expect(resetRes.status).toBe(204);

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'user@acme.test', password: 'brand-new-password' });

      expect(loginRes.status).toBe(200);
    });

    it('responds the same way for an unknown email, without a token', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nobody@acme.test' });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeUndefined();
    });

    it('rejects an invalid reset token', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'not-a-real-token', password: 'brand-new-password' });

      expect(res.status).toBe(400);
    });

    it('rejects reusing an already-used reset token', async () => {
      await createCompanyWithUser('Acme', 'user@acme.test');
      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'user@acme.test' });

      await request(app)
        .post('/api/auth/reset-password')
        .send({ token: forgotRes.body.token, password: 'brand-new-password' });

      const secondReset = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: forgotRes.body.token, password: 'another-password' });

      expect(secondReset.status).toBe(400);
    });
  });
});

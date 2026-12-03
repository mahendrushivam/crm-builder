import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../../../app.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('companies routes', () => {
  it('rejects unauthenticated requests', async () => {
    const res = await request(app).get('/api/companies/me');
    expect(res.status).toBe(401);
  });

  it('returns the callers company', async () => {
    await createCompanyWithUser('Acme', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');

    const res = await admin.get('/api/companies/me');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Acme');
  });

  it('allows an admin to rename the company', async () => {
    await createCompanyWithUser('Acme', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');

    const res = await admin.patch('/api/companies/me').send({ name: 'Acme Corp' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Acme Corp');
  });

  it('forbids a non-admin from renaming the company', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const member = await loginAgent('member@acme.test');

    const res = await member.patch('/api/companies/me').send({ name: 'Hijacked' });
    expect(res.status).toBe(403);
  });
});

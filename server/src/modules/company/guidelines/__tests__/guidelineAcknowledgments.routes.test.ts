import { describe, expect, it } from 'vitest';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('guideline acknowledgments', () => {
  it('lets a user acknowledge a guideline', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const ackRes = await member.post(`/api/guidelines/${uploadRes.body.id}/acknowledge`);
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.acknowledgedAt).toBeDefined();
  });

  it('is idempotent when acknowledging twice', async () => {
    await createCompanyWithUser('Company A', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    await admin.post(`/api/guidelines/${uploadRes.body.id}/acknowledge`);
    const secondAck = await admin.post(`/api/guidelines/${uploadRes.body.id}/acknowledge`);

    expect(secondAck.status).toBe(200);
  });

  it('lets an admin see who has and has not acknowledged', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    await member.post(`/api/guidelines/${uploadRes.body.id}/acknowledge`);

    const statusRes = await admin.get(`/api/guidelines/${uploadRes.body.id}/acknowledgments`);
    expect(statusRes.status).toBe(200);

    const memberRow = statusRes.body.find(
      (row: { email: string }) => row.email === 'member@acme.test',
    );
    const adminRow = statusRes.body.find(
      (row: { email: string }) => row.email === 'admin@acme.test',
    );

    expect(memberRow.acknowledgedAt).not.toBeNull();
    expect(adminRow.acknowledgedAt).toBeNull();
  });

  it('forbids a viewer from viewing the acknowledgment status', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'viewer');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const statusRes = await member.get(`/api/guidelines/${uploadRes.body.id}/acknowledgments`);
    expect(statusRes.status).toBe(403);
  });
});

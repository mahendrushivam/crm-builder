import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../../../app.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('audit logs', () => {
  it('rejects unauthenticated requests', async () => {
    const res = await request(app).get('/api/audit-logs');
    expect(res.status).toBe(401);
  });

  it('forbids a non-admin from viewing audit logs', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const member = await loginAgent('member@acme.test');

    const res = await member.get('/api/audit-logs');
    expect(res.status).toBe(403);
  });

  it('records a login and a guideline upload, scoped to the company', async () => {
    await createCompanyWithUser('Acme', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');

    await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('content'), 'handbook.txt');

    const res = await admin.get('/api/audit-logs');
    expect(res.status).toBe(200);

    const actions = res.body.items.map((row: { action: string }) => row.action);
    expect(actions).toContain('user.logged_in');
    expect(actions).toContain('guideline.uploaded');
  });

  it('does not leak another companys audit logs', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const adminA = await loginAgent('a@acme.test');
    const adminB = await loginAgent('b@acme.test');

    await adminB
      .post('/api/guidelines')
      .field('title', 'B Doc')
      .attach('file', Buffer.from('content'), 'b.txt');

    const res = await adminA.get('/api/audit-logs');
    const actions = res.body.items.map((row: { action: string }) => row.action);
    expect(actions).not.toContain('guideline.uploaded');
  });

  it('groups invitations and role changes under "team", categories under "company"', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    const viewer = await createUserInCompany(company.id, 'viewer@acme.test', 'viewer');
    const admin = await loginAgent('admin@acme.test');
    await admin.post('/api/invitations').send({ emails: ['nina@acme.test'] });
    await admin.patch(`/api/users/${viewer.id}`).send({ role: 'editor' });
    await admin.post(`/api/users/${viewer.id}/deactivate`);
    await admin.post('/api/categories').send({ name: 'Security' });

    const team = await admin.get('/api/audit-logs').query({ type: 'team' });
    expect(team.body.items.map((e: { action: string }) => e.action).sort()).toEqual([
      'invitation.sent',
      'user.deactivated',
      'user.role_changed',
    ]);
    const companyEvents = await admin.get('/api/audit-logs').query({ type: 'company' });
    expect(companyEvents.body.items.map((e: { action: string }) => e.action)).toContain(
      'category.created',
    );
  });
});

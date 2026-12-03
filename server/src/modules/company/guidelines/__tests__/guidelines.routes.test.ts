import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../../../app.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('guidelines routes', () => {
  it('rejects unauthenticated requests', async () => {
    const res = await request(app).get('/api/guidelines');
    expect(res.status).toBe(401);
  });

  it('uploads a guideline and lists it scoped to the company', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .field('description', 'Employee handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.title).toBe('Handbook');

    const listRes = await agentA.get('/api/guidelines');
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].title).toBe('Handbook');
  });

  it('rejects an upload missing a title or file', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const res = await agentA.post('/api/guidelines').field('title', 'No file attached');
    expect(res.status).toBe(400);
  });

  it('does not leak another companys guidelines in the list', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const agentA = await loginAgent('a@acme.test');
    const agentB = await loginAgent('b@acme.test');

    await agentB
      .post('/api/guidelines')
      .field('title', 'B Doc')
      .attach('file', Buffer.from('b content'), 'b.txt');

    const listA = await agentA.get('/api/guidelines');
    expect(listA.body.items).toHaveLength(0);
  });

  it('allows downloading your own guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const downloadRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/download`);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.text).toBe('hello world');
  });

  it('forbids downloading another companys guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const agentA = await loginAgent('a@acme.test');
    const agentB = await loginAgent('b@acme.test');

    const uploadRes = await agentB
      .post('/api/guidelines')
      .field('title', 'B Doc')
      .attach('file', Buffer.from('b content'), 'b.txt');

    const downloadRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/download`);
    expect(downloadRes.status).toBe(404);
  });

  it('returns 404 for a nonexistent guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const res = await agentA.get('/api/guidelines/999999/download');
    expect(res.status).toBe(404);
  });

  it('allows the uploader to edit their own guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const updateRes = await agentA
      .patch(`/api/guidelines/${uploadRes.body.id}`)
      .send({ title: 'Updated Handbook', description: 'new description' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.title).toBe('Updated Handbook');
    expect(updateRes.body.description).toBe('new description');
  });

  it('allows an admin to edit another users guideline in the same company', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const member = await loginAgent('member@acme.test');
    const admin = await loginAgent('admin@acme.test');

    const uploadRes = await member
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const updateRes = await admin
      .patch(`/api/guidelines/${uploadRes.body.id}`)
      .send({ title: 'Admin edited' });

    expect(updateRes.status).toBe(200);
  });

  it("forbids an Editor outside the category's editor group from editing a guideline", async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    await createUserInCompany(company.id, 'other@acme.test', 'editor', { editorGroup: false });
    const admin = await loginAgent('admin@acme.test');
    const other = await loginAgent('other@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const updateRes = await other
      .patch(`/api/guidelines/${uploadRes.body.id}`)
      .send({ title: 'Hijacked' });

    expect(updateRes.status).toBe(403);
  });

  it('allows the uploader to delete their own guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('hello world'), 'handbook.txt');

    const deleteRes = await agentA.delete(`/api/guidelines/${uploadRes.body.id}`);
    expect(deleteRes.status).toBe(204);

    const listRes = await agentA.get('/api/guidelines');
    expect(listRes.body.items).toHaveLength(0);
  });

  it('forbids deleting another companys guideline', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const agentA = await loginAgent('a@acme.test');
    const agentB = await loginAgent('b@acme.test');

    const uploadRes = await agentB
      .post('/api/guidelines')
      .field('title', 'B Doc')
      .attach('file', Buffer.from('b content'), 'b.txt');

    const deleteRes = await agentA.delete(`/api/guidelines/${uploadRes.body.id}`);
    expect(deleteRes.status).toBe(404);
  });
});

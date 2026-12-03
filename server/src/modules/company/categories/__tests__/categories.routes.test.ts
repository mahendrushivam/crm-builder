import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../../../app.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
  TEST_PASSWORD,
} from '../../../../test/helpers.js';

type Agent = Awaited<ReturnType<typeof loginAgent>>;

async function upload(agent: Agent, title: string, categoryId?: number) {
  const req = agent.post('/api/guidelines').field('title', title);
  if (categoryId) req.field('categoryId', String(categoryId));
  const res = await req.attach('file', Buffer.from(title), `${title}.txt`);
  expect(res.status).toBe(201);
  return res.body as { id: number; categoryId: number };
}

async function setup() {
  const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
  await createUserInCompany(company.id, 'member@acme.test');
  return {
    admin: await loginAgent('admin@acme.test'),
    member: await loginAgent('member@acme.test'),
  };
}

describe('categories', () => {
  it('new companies start with a "General" category', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/register')
      .send({ companyName: 'New Co', email: 'owner@new.test', password: TEST_PASSWORD });

    const res = await agent.get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject([{ name: 'General', position: 0, guidelineCount: 0 }]);
  });

  it('lists categories in order with published counts; archived counts only for admins', async () => {
    const { admin, member } = await setup();
    const security = (await admin.post('/api/categories').send({ name: 'Security' })).body;
    await upload(admin, 'A', security.id);
    const archived = await upload(admin, 'B', security.id);
    await admin.post(`/api/guidelines/${archived.id}/archive`);

    const adminView = await admin.get('/api/categories');
    expect(adminView.body.map((c: { name: string }) => c.name)).toEqual(['General', 'Security']);
    expect(adminView.body[1]).toMatchObject({ guidelineCount: 1, archivedCount: 1 });

    const memberView = await member.get('/api/categories');
    expect(memberView.body[1]).toMatchObject({ guidelineCount: 1, archivedCount: null });
  });

  it('lets admins create and rename, rejecting case-insensitive duplicates', async () => {
    const { admin } = await setup();
    const created = await admin.post('/api/categories').send({ name: 'HR Policies' });
    expect(created.status).toBe(201);

    expect((await admin.post('/api/categories').send({ name: 'hr policies' })).status).toBe(409);
    expect((await admin.post('/api/categories').send({ name: '  ' })).status).toBe(400);

    const renamed = await admin
      .patch(`/api/categories/${created.body.id}`)
      .send({ name: 'People' });
    expect(renamed.body.name).toBe('People');
    expect(
      (await admin.patch(`/api/categories/${created.body.id}`).send({ name: 'general' })).status,
    ).toBe(409);
  });

  it('reorders with a complete, duplicate-free list of ids', async () => {
    const { admin } = await setup();
    const general = (await admin.get('/api/categories')).body[0];
    const b = (await admin.post('/api/categories').send({ name: 'B' })).body;
    const c = (await admin.post('/api/categories').send({ name: 'C' })).body;

    expect(
      (await admin.put('/api/categories/order').send({ ids: [c.id, general.id] })).status,
    ).toBe(400);
    expect(
      (await admin.put('/api/categories/order').send({ ids: [c.id, c.id, b.id] })).status,
    ).toBe(400);
    expect(
      (await admin.put('/api/categories/order').send({ ids: [c.id, general.id, b.id] })).status,
    ).toBe(204);

    const names = (await admin.get('/api/categories')).body.map((x: { name: string }) => x.name);
    expect(names).toEqual(['C', 'General', 'B']);
  });

  it('deletes empty categories, and moves guidelines when asked', async () => {
    const { admin } = await setup();
    const general = (await admin.get('/api/categories')).body[0];
    const empty = (await admin.post('/api/categories').send({ name: 'Empty' })).body;
    const full = (await admin.post('/api/categories').send({ name: 'Full' })).body;
    const g = await upload(admin, 'Policy', full.id);

    expect((await admin.delete(`/api/categories/${empty.id}`)).status).toBe(204);

    const blocked = await admin.delete(`/api/categories/${full.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.guidelineCount).toBe(1);

    expect(
      (await admin.delete(`/api/categories/${full.id}`).query({ moveTo: full.id })).status,
    ).toBe(400);
    expect(
      (await admin.delete(`/api/categories/${full.id}`).query({ moveTo: general.id })).status,
    ).toBe(204);
    expect((await admin.get(`/api/guidelines/${g.id}`)).body.categoryId).toBe(general.id);
  });

  it("won't delete the last category", async () => {
    const { admin } = await setup();
    const [general] = (await admin.get('/api/categories')).body;
    expect((await admin.delete(`/api/categories/${general.id}`)).status).toBe(409);
  });

  it('is admin-only to manage, and scoped to the company', async () => {
    const { admin, member } = await setup();
    await createCompanyWithUser('Other', 'other@other.test');
    const other = await loginAgent('other@other.test');
    const cat = (await admin.post('/api/categories').send({ name: 'Mine' })).body;

    expect((await member.post('/api/categories').send({ name: 'X' })).status).toBe(403);
    expect((await member.patch(`/api/categories/${cat.id}`).send({ name: 'X' })).status).toBe(403);
    expect((await member.delete(`/api/categories/${cat.id}`)).status).toBe(403);
    expect((await other.patch(`/api/categories/${cat.id}`).send({ name: 'Stolen' })).status).toBe(
      404,
    );
    expect((await other.delete(`/api/categories/${cat.id}`)).status).toBe(404);

    // Uploading into another company's category is rejected.
    const res = await other
      .post('/api/guidelines')
      .field('title', 'X')
      .field('categoryId', String(cat.id))
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(res.status).toBe(400);
  });
});

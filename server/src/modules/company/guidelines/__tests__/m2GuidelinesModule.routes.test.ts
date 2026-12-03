/** M2: categories on guidelines, ownership (D6), archive/restore, permissions. */
import { describe, expect, it } from 'vitest';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

type Agent = Awaited<ReturnType<typeof loginAgent>>;

async function upload(agent: Agent, title = 'Handbook', extra: Record<string, string> = {}) {
  const req = agent.post('/api/guidelines').field('title', title);
  for (const [k, v] of Object.entries(extra)) req.field(k, v);
  const res = await req.attach('file', Buffer.from(title), `${title}.txt`);
  expect(res.status).toBe(201);
  return res.body as { id: number };
}

async function setup() {
  const { company, user: adminUser } = await createCompanyWithUser('Acme', 'admin@acme.test');
  const alice = await createUserInCompany(company.id, 'alice@acme.test');
  const bob = await createUserInCompany(company.id, 'bob@acme.test');
  return {
    company,
    adminUser,
    alice,
    bob,
    admin: await loginAgent('admin@acme.test'),
    aliceAgent: await loginAgent('alice@acme.test'),
    bobAgent: await loginAgent('bob@acme.test'),
  };
}

describe('guidelines in categories', () => {
  it('files uploads under the default category unless one is chosen, and filters by category', async () => {
    const { admin } = await setup();
    const security = (await admin.post('/api/categories').send({ name: 'Security' })).body;
    await upload(admin, 'General thing');
    await upload(admin, 'Secure thing', { categoryId: String(security.id) });

    const all = await admin.get('/api/guidelines');
    const byTitle = Object.fromEntries(
      all.body.items.map((g: { title: string; categoryName: string }) => [g.title, g.categoryName]),
    );
    expect(byTitle).toEqual({ 'General thing': 'General', 'Secure thing': 'Security' });

    const filtered = await admin.get('/api/guidelines').query({ categoryId: security.id });
    expect(filtered.body.items.map((g: { title: string }) => g.title)).toEqual(['Secure thing']);
  });
});

describe('ownership (fixes D6)', () => {
  it('the uploader becomes owner and author, and keeps edit rights after someone else uploads a version', async () => {
    const { admin, aliceAgent, alice } = await setup();
    const g = await upload(aliceAgent);

    const created = (await aliceAgent.get(`/api/guidelines/${g.id}`)).body;
    expect(created).toMatchObject({ ownerId: alice.id, ownerEmail: 'alice@acme.test' });

    // Before M2, this admin upload silently made the admin the only non-admin "owner".
    await admin
      .post(`/api/guidelines/${g.id}/versions`)
      .attach('file', Buffer.from('v2'), 'v2.txt');

    const after = (await aliceAgent.get(`/api/guidelines/${g.id}`)).body;
    expect(after).toMatchObject({
      ownerId: alice.id,
      uploadedByEmail: 'admin@acme.test',
      version: 2,
    });
    expect(after.permissions.edit).toBe(true);
    expect(
      (await aliceAgent.patch(`/api/guidelines/${g.id}`).send({ title: 'Still mine' })).status,
    ).toBe(200);
  });

  it("Editors outside the category's editor group cannot edit or version it; admins can (D-10)", async () => {
    const { admin, aliceAgent, company } = await setup();
    await createUserInCompany(company.id, 'carol@acme.test', 'editor', { editorGroup: false });
    const bobAgent = await loginAgent('carol@acme.test');
    const g = await upload(aliceAgent);

    expect((await bobAgent.get(`/api/guidelines/${g.id}`)).body.permissions.edit).toBe(false);
    expect((await bobAgent.patch(`/api/guidelines/${g.id}`).send({ title: 'x' })).status).toBe(403);
    expect(
      (
        await bobAgent
          .post(`/api/guidelines/${g.id}/versions`)
          .attach('file', Buffer.from('x'), 'x.txt')
      ).status,
    ).toBe(403);
    expect(
      (await admin.patch(`/api/guidelines/${g.id}`).send({ title: 'Admin edit' })).status,
    ).toBe(200);
  });

  it('only admins hand a guideline to a new owner, who must be able to edit', async () => {
    const { admin, aliceAgent, bob, company } = await setup();
    const g = await upload(aliceAgent);

    expect(
      (await aliceAgent.patch(`/api/guidelines/${g.id}`).send({ title: 'x', ownerId: bob.id }))
        .status,
    ).toBe(403);

    const reassigned = await admin
      .patch(`/api/guidelines/${g.id}`)
      .send({ title: 'Handbook', ownerId: bob.id });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.ownerId).toBe(bob.id);

    await createCompanyWithUser('Other', 'stranger@other.test');
    const outsider = await admin.get('/api/guidelines/owner-candidates');
    expect(outsider.body.map((u: { email: string }) => u.email)).not.toContain(
      'stranger@other.test',
    );
    expect(company.id).toBeGreaterThan(0);
  });

  it('records what changed when details are edited', async () => {
    const { admin } = await setup();
    const g = await upload(admin, 'Old title');
    await admin
      .patch(`/api/guidelines/${g.id}`)
      .send({ title: 'New title', description: 'Now with a description' });

    const log = await admin.get('/api/audit-logs').query({ type: 'guidelines' });
    const updated = log.body.items.find(
      (e: { action: string }) => e.action === 'guideline.updated',
    );
    expect(updated.metadata.changes).toMatchObject({
      title: { from: 'Old title', to: 'New title' },
      description: { from: null, to: 'Now with a description' },
    });
  });
});

describe('archive, restore and delete (D-6: admins only)', () => {
  it('archives and restores; archived guidelines leave lists, counts and member views', async () => {
    const { admin, aliceAgent } = await setup();
    const keep = await upload(admin, 'Keep');
    const old = await upload(admin, 'Old');

    expect((await aliceAgent.post(`/api/guidelines/${old.id}/archive`)).status).toBe(403);
    const archived = await admin.post(`/api/guidelines/${old.id}/archive`);
    expect(archived.body).toMatchObject({ status: 'archived' });
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await admin.post(`/api/guidelines/${old.id}/archive`)).status).toBe(409);

    const memberList = await aliceAgent.get('/api/guidelines');
    expect(memberList.body.items.map((g: { id: number }) => g.id)).toEqual([keep.id]);
    expect((await aliceAgent.get('/api/guidelines/summary')).body.total).toBe(1);
    expect((await aliceAgent.get(`/api/guidelines/${old.id}`)).status).toBe(404);
    expect((await aliceAgent.get(`/api/guidelines/${old.id}/download`)).status).toBe(404);
    expect((await aliceAgent.get('/api/guidelines').query({ status: 'archived' })).status).toBe(
      403,
    );

    const adminArchive = await admin.get('/api/guidelines').query({ status: 'archived' });
    expect(adminArchive.body.items.map((g: { id: number }) => g.id)).toEqual([old.id]);
    expect((await admin.post(`/api/guidelines/${old.id}/acknowledge`)).status).toBe(409);
    expect(
      (
        await admin
          .post(`/api/guidelines/${old.id}/versions`)
          .attach('file', Buffer.from('x'), 'x.txt')
      ).status,
    ).toBe(409);

    expect((await admin.post(`/api/guidelines/${old.id}/unarchive`)).body.status).toBe('published');
    expect((await aliceAgent.get(`/api/guidelines/${old.id}`)).status).toBe(200);
  });

  it('only admins delete permanently, even their own uploads for members', async () => {
    const { admin, aliceAgent } = await setup();
    const mine = await upload(aliceAgent);

    expect((await aliceAgent.get(`/api/guidelines/${mine.id}`)).body.permissions).toMatchObject({
      edit: true,
      archive: false,
      delete: false,
    });
    expect((await aliceAgent.delete(`/api/guidelines/${mine.id}`)).status).toBe(403);
    expect((await admin.delete(`/api/guidelines/${mine.id}`)).status).toBe(204);
  });
});

describe('permissions in the session', () => {
  it('exposes the signed-in user’s permissions for the UI', async () => {
    const { admin, aliceAgent } = await setup();
    const adminMe = (await admin.get('/api/auth/me')).body;
    const memberMe = (await aliceAgent.get('/api/auth/me')).body;

    expect(adminMe.permissions).toEqual(
      expect.arrayContaining(['guidelines.archive', 'team.manage']),
    );
    expect(memberMe.permissions).toEqual(
      expect.arrayContaining(['guidelines.view', 'guidelines.create', 'guidelines.edit']),
    );
    expect(memberMe.permissions).not.toContain('guidelines.archive');
  });
});

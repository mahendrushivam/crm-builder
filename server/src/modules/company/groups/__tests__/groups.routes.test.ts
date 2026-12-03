/** M5: groups, category access and editor groups, and how they change what people see (mocks 07, 08, 09). */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { app } from '../../../../app.js';
import { db } from '../../../../db/index.js';
import { auditLogs } from '../../../../db/schema.js';
import {
  TEST_PASSWORD,
  createCompanyWithUser,
  createUserInCompany,
  deliverQueuedEmail,
  loginAgent,
} from '../../../../test/helpers.js';

async function setup() {
  const { company, user: adminUser } = await createCompanyWithUser('Acme', 'admin@acme.test');
  const priya = await createUserInCompany(company.id, 'priya@acme.test', 'viewer');
  const sam = await createUserInCompany(company.id, 'sam@acme.test', 'editor', {
    editorGroup: false,
  });
  const admin = await loginAgent('admin@acme.test');
  const leadership = (await admin.post('/api/categories').send({ name: 'Leadership' })).body;
  const board = await admin
    .post('/api/guidelines')
    .field('title', 'Board pay')
    .field('categoryId', String(leadership.id))
    .attach('file', Buffer.from('x'), 'x.txt');
  return { company, adminUser, priya, sam, admin, leadership, boardId: board.body.id as number };
}

describe('groups API', () => {
  it('creates groups with members, lists them with the categories they open, renames and deletes', async () => {
    const { admin, priya, sam, leadership } = await setup();
    const created = await admin
      .post('/api/groups')
      .send({ name: 'Leadership', memberIds: [priya.id] });
    expect(created.status).toBe(201);
    const groupId = created.body.id;
    expect((await admin.post('/api/groups').send({ name: 'leadership' })).status).toBe(409);

    await admin
      .patch(`/api/categories/${leadership.id}`)
      .send({ visibility: 'restricted', accessGroupIds: [groupId] });
    await admin
      .patch(`/api/groups/${groupId}`)
      .send({ name: 'Leadership team', memberIds: [priya.id, sam.id] });

    const list = await admin.get('/api/groups');
    expect(list.body).toEqual([
      {
        id: groupId,
        name: 'Leadership team',
        createdAt: expect.any(String),
        members: [
          expect.objectContaining({ email: 'priya@acme.test', role: 'viewer' }),
          expect.objectContaining({ email: 'sam@acme.test', role: 'editor' }),
        ],
        canSee: [{ id: leadership.id, name: 'Leadership' }],
        canEdit: [],
      },
    ]);

    expect((await admin.delete(`/api/groups/${groupId}`)).status).toBe(204);
    expect((await admin.get('/api/groups')).body).toEqual([]);
    const actions = (await db.select().from(auditLogs)).map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'group.created',
        'group.renamed',
        'group.members_changed',
        'group.deleted',
      ]),
    );
  });

  it('validates input and company boundaries, and is Admin-only to change', async () => {
    const { admin, company } = await setup();
    const { user: outsider } = await createCompanyWithUser('Globex', 'g@globex.test');
    expect((await admin.post('/api/groups').send({ name: '' })).status).toBe(400);
    expect(
      (await admin.post('/api/groups').send({ name: 'X', memberIds: [outsider.id] })).status,
    ).toBe(400);
    expect((await admin.post('/api/groups').send({ name: 'X', memberIds: 'all' })).status).toBe(
      400,
    );

    const globex = await loginAgent('g@globex.test');
    const ours = (await admin.post('/api/groups').send({ name: 'Ours' })).body;
    expect((await globex.patch(`/api/groups/${ours.id}`).send({ name: 'Theirs' })).status).toBe(
      404,
    );
    expect((await globex.delete(`/api/groups/${ours.id}`)).status).toBe(404);

    await createUserInCompany(company.id, 'ed@acme.test', 'editor');
    const editor = await loginAgent('ed@acme.test');
    expect((await editor.get('/api/groups')).status).toBe(200);
    expect((await editor.post('/api/groups').send({ name: 'Mine' })).status).toBe(403);
    const viewer = await loginAgent('priya@acme.test');
    expect((await viewer.get('/api/groups')).status).toBe(403);
  });
});

describe('category access', () => {
  it('restricting a category hides it from everyone outside its groups, immediately', async () => {
    const { admin, priya, leadership, boardId } = await setup();
    const viewer = await loginAgent('priya@acme.test');
    expect((await viewer.get(`/api/guidelines/${boardId}`)).status).toBe(200);

    const group = (await admin.post('/api/groups').send({ name: 'Leadership' })).body;
    const res = await admin
      .patch(`/api/categories/${leadership.id}`)
      .send({ visibility: 'restricted', accessGroupIds: [group.id] });
    expect(res.status).toBe(200);
    expect((await viewer.get(`/api/guidelines/${boardId}`)).status).toBe(404);
    expect(
      (await viewer.get('/api/categories')).body.map((c: { name: string }) => c.name),
    ).not.toContain('Leadership');

    await admin.put(`/api/users/${priya.id}/groups`).send({ groupIds: [group.id] });
    expect((await viewer.get(`/api/guidelines/${boardId}`)).status).toBe(200);

    const categories = await admin.get('/api/categories');
    expect(categories.body.find((c: { id: number }) => c.id === leadership.id)).toMatchObject({
      visibility: 'restricted',
      accessGroups: [{ id: group.id, name: 'Leadership' }],
      editorGroups: [],
      canEdit: true,
    });
    const [entry] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'category.access_changed'));
    expect(entry.metadata).toEqual({
      name: 'Leadership',
      visibility: 'restricted',
      accessGroups: ['Leadership'],
    });
  });

  it('editor groups decide which Editors can edit, and also let them see the category', async () => {
    const { admin, sam, leadership, boardId } = await setup();
    const editor = await loginAgent('sam@acme.test');
    const editors = (
      await admin.post('/api/groups').send({ name: 'Board editors', memberIds: [sam.id] })
    ).body;
    await admin
      .patch(`/api/categories/${leadership.id}`)
      .send({ visibility: 'restricted', accessGroupIds: [] });
    expect((await editor.get(`/api/guidelines/${boardId}`)).status).toBe(404);

    await admin.patch(`/api/categories/${leadership.id}`).send({ editorGroupIds: [editors.id] });
    const detail = await editor.get(`/api/guidelines/${boardId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.permissions.edit).toBe(true);
    expect(
      (await editor.patch(`/api/guidelines/${boardId}`).send({ title: 'Board pay 2027' })).status,
    ).toBe(200);
  });

  it('validates visibility and group ids, and is Admin-only', async () => {
    const { admin, leadership, company } = await setup();
    expect(
      (await admin.patch(`/api/categories/${leadership.id}`).send({ visibility: 'secret' })).status,
    ).toBe(400);
    expect(
      (await admin.patch(`/api/categories/${leadership.id}`).send({ accessGroupIds: [999] }))
        .status,
    ).toBe(400);
    expect((await admin.patch(`/api/categories/${leadership.id}`).send({})).status).toBe(400);
    await createUserInCompany(company.id, 'ed@acme.test', 'editor');
    const editor = await loginAgent('ed@acme.test');
    expect(
      (await editor.patch(`/api/categories/${leadership.id}`).send({ visibility: 'restricted' }))
        .status,
    ).toBe(403);
  });
});

describe('Access tab and access preview', () => {
  it('explains who can see a guideline and why', async () => {
    const { admin, priya, sam, leadership, boardId } = await setup();
    const readers = (
      await admin.post('/api/groups').send({ name: 'Leadership', memberIds: [priya.id] })
    ).body;
    const editors = (
      await admin.post('/api/groups').send({ name: 'Board editors', memberIds: [sam.id] })
    ).body;
    await admin.patch(`/api/categories/${leadership.id}`).send({
      visibility: 'restricted',
      accessGroupIds: [readers.id],
      editorGroupIds: [editors.id],
    });

    const res = await admin.get(`/api/guidelines/${boardId}/access`);
    expect(res.body).toMatchObject({
      category: { id: leadership.id, name: 'Leadership', visibility: 'restricted' },
      accessGroups: [{ name: 'Leadership' }],
      editorGroups: [{ name: 'Board editors' }],
    });
    expect(
      res.body.audience.map(
        (p: { email: string; reason: string; via: string[]; canEdit: boolean }) => [
          p.email,
          p.reason,
          p.via,
          p.canEdit,
        ],
      ),
    ).toEqual([
      ['admin@acme.test', 'admin', [], true],
      ['priya@acme.test', 'group', ['Leadership'], false],
      ['sam@acme.test', 'group', ['Board editors'], true],
    ]);
  });

  it('previews what a role and groups would see, or what a given person sees', async () => {
    const { admin, priya, leadership } = await setup();
    const readers = (await admin.post('/api/groups').send({ name: 'Leadership' })).body;
    await admin
      .patch(`/api/categories/${leadership.id}`)
      .send({ visibility: 'restricted', accessGroupIds: [readers.id] });
    await admin
      .post('/api/guidelines')
      .field('title', 'Open thing')
      .attach('file', Buffer.from('x'), 'x.txt');

    const outside = await admin.get('/api/groups/access-preview').query({ role: 'viewer' });
    expect(outside.body).toMatchObject({ visibleGuidelines: 1, totalGuidelines: 2 });
    expect(
      outside.body.categories.find((c: { name: string }) => c.name === 'Leadership'),
    ).toMatchObject({ access: 'hidden', published: 1 });

    const inside = await admin
      .get('/api/groups/access-preview')
      .query({ role: 'viewer', groupIds: String(readers.id) });
    expect(inside.body.visibleGuidelines).toBe(2);
    expect(
      inside.body.categories.find((c: { name: string }) => c.name === 'Leadership'),
    ).toMatchObject({ access: 'group', via: ['Leadership'] });

    const asPriya = await admin.get('/api/groups/access-preview').query({ userId: priya.id });
    expect(asPriya.body).toMatchObject({
      visibleGuidelines: 1,
      person: { email: 'priya@acme.test' },
    });
    const asAdmin = await admin.get('/api/groups/access-preview').query({ role: 'admin' });
    expect(asAdmin.body.visibleGuidelines).toBe(2);
    expect((await admin.get('/api/groups/access-preview').query({ groupIds: '999' })).status).toBe(
      400,
    );
  });
});

describe('groups on people and invitations', () => {
  it('admins set someone’s groups; the team list shows them and can filter by group', async () => {
    const { admin, priya } = await setup();
    const group = (await admin.post('/api/groups').send({ name: 'Leadership' })).body;
    const res = await admin.put(`/api/users/${priya.id}/groups`).send({ groupIds: [group.id] });
    expect(res.body.groups).toEqual([{ id: group.id, name: 'Leadership' }]);
    const filtered = await admin.get('/api/users').query({ groupId: group.id });
    expect(filtered.body.items.map((m: { email: string }) => m.email)).toEqual(['priya@acme.test']);
    expect(
      (await admin.put(`/api/users/${priya.id}/groups`).send({ groupIds: [12345] })).status,
    ).toBe(400);
    const [entry] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'user.groups_changed'));
    expect(entry.metadata).toEqual({ email: 'priya@acme.test', groups: ['Leadership'] });
  });

  it('invitees join the chosen groups when they accept, and the email says so', async () => {
    const { admin, leadership, boardId } = await setup();
    const group = (await admin.post('/api/groups').send({ name: 'Leadership' })).body;
    await admin
      .patch(`/api/categories/${leadership.id}`)
      .send({ visibility: 'restricted', accessGroupIds: [group.id] });

    const invited = await admin
      .post('/api/invitations')
      .send({ emails: ['nina@acme.test'], role: 'viewer', groupIds: [group.id] });
    expect(invited.body.invited).toBe(1);
    const list = await admin.get('/api/invitations');
    expect(list.body.items[0].groups).toEqual([{ id: group.id, name: 'Leadership' }]);

    const [email] = await deliverQueuedEmail();
    expect(email.text).toContain('as a Viewer in the Leadership group');
    const token = /\/invite\/([A-Za-z0-9_-]+)/.exec(email.text)![1];
    expect(
      (await request(app).get('/api/invitations/lookup').query({ token })).body.groups,
    ).toEqual(['Leadership']);

    const nina = request.agent(app);
    expect(
      (
        await nina
          .post('/api/invitations/accept')
          .send({ token, name: 'Nina', password: TEST_PASSWORD })
      ).status,
    ).toBe(201);
    expect((await nina.get(`/api/guidelines/${boardId}`)).status).toBe(200);
    expect(
      (await admin.post('/api/invitations').send({ emails: ['x@acme.test'], groupIds: [999] }))
        .status,
    ).toBe(400);
  });
});

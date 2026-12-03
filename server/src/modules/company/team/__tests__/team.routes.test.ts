/** M4: team management (mock 07). Roles, deactivation instead of deletion, last-admin guard. */
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { and, eq } from 'drizzle-orm';
import { app } from '../../../../app.js';
import { db } from '../../../../db/index.js';
import { auditLogs, guidelines, users } from '../../../../db/schema.js';
import {
  TEST_PASSWORD,
  createCompanyWithUser,
  createUserInCompany,
  defaultEditorGroup,
  deliverQueuedEmail,
  loginAgent,
} from '../../../../test/helpers.js';
import { assertAnotherActiveAdmin } from '../members.service.js';

async function company() {
  const registered = await request(app).post('/api/auth/register').send({
    companyName: 'Acme',
    email: 'alex@acme.test',
    password: TEST_PASSWORD,
    name: 'Alex Morgan',
  });
  const companyId = registered.body.companyId as number;
  const admin = await loginAgent('alex@acme.test');
  const editor = await createUserInCompany(companyId, 'jordan@acme.test', 'editor');
  const viewer = await createUserInCompany(companyId, 'priya@acme.test', 'viewer');
  return { companyId, adminId: registered.body.id as number, admin, editor, viewer };
}

async function publish(agent: request.Agent, title: string) {
  const res = await agent
    .post('/api/guidelines')
    .field('title', title)
    .attach('file', Buffer.from(title), `${title}.txt`);
  expect(res.status).toBe(201);
  return res.body as { id: number };
}

describe('GET /api/users (team list)', () => {
  it('lists members with role, status, last activity and acknowledgment progress', async () => {
    const { admin, viewer } = await company();
    const g = await publish(admin, 'Handbook');
    await publish(admin, 'Security');
    const priya = await loginAgent('priya@acme.test');
    await priya.post(`/api/guidelines/${g.id}/acknowledge`);

    const res = await admin.get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.publishedGuidelines).toBe(2);
    expect(res.body.stats).toEqual({ active: 3, deactivated: 0, pendingInvitations: 0, groups: 1 });
    const byEmail = Object.fromEntries(res.body.items.map((m: { email: string }) => [m.email, m]));
    expect(byEmail['alex@acme.test']).toMatchObject({
      name: 'Alex Morgan',
      role: 'admin',
      registeredCompany: true,
    });
    expect(byEmail['priya@acme.test']).toMatchObject({
      id: viewer.id,
      role: 'viewer',
      status: 'active',
      acknowledgedCount: 1,
      visibleGuidelines: 2,
      groups: [],
      registeredCompany: false,
    });
    expect(byEmail['jordan@acme.test'].groups).toEqual([
      { id: expect.any(Number), name: 'General editors' },
    ]);
    expect(byEmail['priya@acme.test'].lastActiveAt).not.toBeNull();
    expect(byEmail['jordan@acme.test'].lastActiveAt).toBeNull();
  });

  it('filters by search (name or email), role and status', async () => {
    const { admin, viewer } = await company();
    await db.update(users).set({ name: 'Priya Shah' }).where(eq(users.id, viewer.id));

    expect(
      (await admin.get('/api/users').query({ search: 'shah' })).body.items.map(
        (m: { email: string }) => m.email,
      ),
    ).toEqual(['priya@acme.test']);
    expect((await admin.get('/api/users').query({ role: 'editor' })).body.total).toBe(1);
    await admin.post(`/api/users/${viewer.id}/deactivate`);
    expect((await admin.get('/api/users').query({ status: 'deactivated' })).body.total).toBe(1);
  });

  it('lets editors see the team read-only, and keeps viewers out', async () => {
    const { viewer } = await company();
    const editor = await loginAgent('jordan@acme.test');
    const res = await editor.get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.stats.pendingInvitations).toBeNull();
    expect(res.body.roleMigration).toBeNull();
    expect((await editor.patch(`/api/users/${viewer.id}`).send({ role: 'editor' })).status).toBe(
      403,
    );
    expect((await editor.post(`/api/users/${viewer.id}/deactivate`)).status).toBe(403);

    const priya = await loginAgent('priya@acme.test');
    expect((await priya.get('/api/users')).status).toBe(403);
  });

  it('shows admins the one-time notice about migrated roles', async () => {
    const { admin, companyId, editor } = await company();
    await db.insert(auditLogs).values({
      companyId,
      userId: null,
      action: 'team.roles_migrated',
      entityType: 'company',
      entityId: companyId,
      metadata: { editors: [{ id: editor.id, email: editor.email }], viewerCount: 1 },
    });
    const res = await admin.get('/api/users');
    expect(res.body.roleMigration).toMatchObject({
      id: expect.any(Number),
      metadata: { editors: [{ id: editor.id, email: 'jordan@acme.test' }], viewerCount: 1 },
    });
  });
});

describe('PATCH /api/users/:id (role changes)', () => {
  it('changes a role, takes effect on the next request and is audit-logged', async () => {
    const { admin, viewer, companyId } = await company();
    const priya = await loginAgent('priya@acme.test');
    expect(
      (
        await priya
          .post('/api/guidelines')
          .field('title', 'X')
          .attach('file', Buffer.from('x'), 'x.txt')
      ).status,
    ).toBe(403);

    const res = await admin.patch(`/api/users/${viewer.id}`).send({ role: 'editor' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: viewer.id, role: 'editor' });
    // An Editor edits only where they're in an editor group (D-10).
    const denied = await priya
      .post('/api/guidelines')
      .field('title', 'X')
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(denied.status).toBe(403);
    expect(denied.body.error).toMatch(/editor group/);
    const group = await defaultEditorGroup(companyId);
    expect(
      (await admin.put(`/api/users/${viewer.id}/groups`).send({ groupIds: [group.id] })).status,
    ).toBe(200);
    expect(
      (
        await priya
          .post('/api/guidelines')
          .field('title', 'X')
          .attach('file', Buffer.from('x'), 'x.txt')
      ).status,
    ).toBe(201);

    const [entry] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.companyId, companyId), eq(auditLogs.action, 'user.role_changed')));
    expect(entry.metadata).toEqual({ email: 'priya@acme.test', from: 'viewer', to: 'editor' });

    // They're told by email.
    const [email] = await deliverQueuedEmail();
    expect(email).toMatchObject({
      to: 'priya@acme.test',
      subject: 'Your role in Acme is now Editor',
    });
    expect(email.text).toContain('Alex Morgan changed your role in Acme to Editor.');
  });

  it('rejects unknown roles, your own role and other companies', async () => {
    const { admin, adminId, viewer } = await company();
    expect((await admin.patch(`/api/users/${viewer.id}`).send({ role: 'owner' })).status).toBe(400);
    expect((await admin.patch(`/api/users/${viewer.id}`).send({ role: 'member' })).status).toBe(
      400,
    );
    expect((await admin.patch(`/api/users/${adminId}`).send({ role: 'viewer' })).status).toBe(400);
    const { user: outsider } = await createCompanyWithUser('Globex', 'g@globex.test');
    expect((await admin.patch(`/api/users/${outsider.id}`).send({ role: 'viewer' })).status).toBe(
      404,
    );
  });

  it('lets an admin rename someone', async () => {
    const { admin, viewer } = await company();
    const res = await admin.patch(`/api/users/${viewer.id}`).send({ name: '  Priya   Shah ' });
    expect(res.body.name).toBe('Priya Shah');
  });

  it('always keeps one active admin, even when two admins demote each other at once', async () => {
    const { admin, adminId, companyId } = await company();
    const sam = await createUserInCompany(companyId, 'sam@acme.test', 'admin');
    const samAgent = await loginAgent('sam@acme.test');

    const [a, b] = await Promise.all([
      admin.patch(`/api/users/${sam.id}`).send({ role: 'editor' }),
      samAgent.patch(`/api/users/${adminId}`).send({ role: 'editor' }),
    ]);
    // Whoever loses is either already demoted (403) or stopped by the guard (409).
    expect([a.status, b.status].filter((s) => s === 200)).toHaveLength(1);
    expect([403, 409]).toContain(a.status === 200 ? b.status : a.status);
    const activeAdmins = () =>
      db
        .select()
        .from(users)
        .where(
          and(eq(users.companyId, companyId), eq(users.role, 'admin'), eq(users.status, 'active')),
        );
    expect(await activeAdmins()).toHaveLength(1);

    // The guard itself, raced directly: two transactions each demoting "the other" admin.
    await db.update(users).set({ role: 'admin' }).where(eq(users.companyId, companyId));
    await db.update(users).set({ role: 'editor' }).where(eq(users.email, 'jordan@acme.test'));
    await db.update(users).set({ role: 'viewer' }).where(eq(users.email, 'priya@acme.test'));
    const demote = (id: number) =>
      db.transaction(async (tx) => {
        await assertAnotherActiveAdmin(tx, companyId, id, 'demote');
        await tx.update(users).set({ role: 'editor' }).where(eq(users.id, id));
      });
    const outcomes = await Promise.allSettled([demote(adminId), demote(sam.id)]);
    expect(outcomes.map((o) => o.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(
      String((outcomes.find((o) => o.status === 'rejected') as PromiseRejectedResult).reason),
    ).toMatch(/last active admin/);
    expect(await activeAdmins()).toHaveLength(1);
  });
});

describe('deactivate / reactivate', () => {
  it('signs the person out immediately, blocks sign-in and keeps their history', async () => {
    const { admin, editor } = await company();
    const jordan = await loginAgent('jordan@acme.test');
    const g = await publish(jordan, 'Expenses');

    const res = await admin.post(`/api/users/${editor.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'deactivated', deactivatedAt: expect.any(String) });

    expect((await jordan.get('/api/auth/me')).status).toBe(401);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'jordan@acme.test', password: TEST_PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error).toMatch(/deactivated/);

    // Authorship is kept: the guideline still belongs to them.
    const [row] = await db.select().from(guidelines).where(eq(guidelines.id, g.id));
    expect(row.ownerId).toBe(editor.id);
  });

  it('excludes deactivated people from acknowledgment progress', async () => {
    const { admin, viewer } = await company();
    const g = await publish(admin, 'Handbook');
    expect((await admin.get(`/api/guidelines/${g.id}`)).body.memberCount).toBe(3);
    await admin.post(`/api/users/${viewer.id}/deactivate`);

    expect((await admin.get(`/api/guidelines/${g.id}`)).body.memberCount).toBe(2);
    const report = await admin.get(`/api/guidelines/${g.id}/acknowledgments`);
    expect(report.body.map((r: { email: string }) => r.email)).not.toContain('priya@acme.test');
    expect(
      (await admin.get('/api/guidelines/owner-candidates')).body.map(
        (u: { email: string }) => u.email,
      ),
    ).toEqual(['alex@acme.test', 'jordan@acme.test']);
  });

  it('reactivation lets them sign in again, but old sessions stay signed out', async () => {
    const { admin, viewer } = await company();
    const oldSession = await loginAgent('priya@acme.test');
    await admin.post(`/api/users/${viewer.id}/deactivate`);
    const res = await admin.post(`/api/users/${viewer.id}/reactivate`);
    expect(res.body).toMatchObject({ status: 'active', deactivatedAt: null });

    expect((await oldSession.get('/api/auth/me')).status).toBe(401);
    const fresh = await loginAgent('priya@acme.test');
    expect((await fresh.get('/api/auth/me')).status).toBe(200);
  });

  it("can't deactivate yourself, and nobody is deleted any more", async () => {
    const { admin, adminId } = await company();
    expect((await admin.post(`/api/users/${adminId}/deactivate`)).status).toBe(400);
    expect((await admin.delete(`/api/users/${adminId}`)).status).toBe(404);
  });
});

describe('POST /api/users/:id/password-reset', () => {
  it('emails a reset link; the admin never sees it', async () => {
    const { admin, viewer } = await company();
    const priya = await loginAgent('priya@acme.test');

    const res = await admin.post(`/api/users/${viewer.id}/password-reset`);
    expect(res.status).toBe(202);
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);

    const [email] = await deliverQueuedEmail();
    expect(email).toMatchObject({
      to: 'priya@acme.test',
      subject: 'Reset your CRM Builder password',
    });
    expect(email.text).toContain('Alex Morgan sent you a link');
    const token = /reset-password\?token=([a-f0-9]+)/.exec(email.text)?.[1];
    expect(token).toBeDefined();

    expect(
      (
        await request(app)
          .post('/api/auth/reset-password')
          .send({ token, password: 'new-password-1' })
      ).status,
    ).toBe(204);
    // The new password ends existing sessions.
    expect((await priya.get('/api/auth/me')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ email: 'priya@acme.test', password: 'new-password-1' })
      ).status,
    ).toBe(200);
  });
});

describe('POST /api/users (legacy, retired)', () => {
  afterEach(() => {
    delete process.env.LEGACY_USER_CREATE;
  });

  it('is gone unless LEGACY_USER_CREATE is enabled', async () => {
    const { admin } = await company();
    const off = await admin
      .post('/api/users')
      .send({ email: 'new@acme.test', password: TEST_PASSWORD });
    expect(off.status).toBe(410);
    expect(off.body.error).toMatch(/invitations/);

    process.env.LEGACY_USER_CREATE = 'true';
    const on = await admin
      .post('/api/users')
      .send({ email: 'new@acme.test', password: TEST_PASSWORD, role: 'editor' });
    expect(on.status).toBe(201);
    expect(on.body).toMatchObject({ email: 'new@acme.test', role: 'editor', status: 'active' });
    expect(
      (
        await admin
          .post('/api/users')
          .send({ email: 'new2@acme.test', password: TEST_PASSWORD, role: 'member' })
      ).status,
    ).toBe(400);
  });
});

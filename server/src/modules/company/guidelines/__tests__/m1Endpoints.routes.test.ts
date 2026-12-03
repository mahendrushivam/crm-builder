/** API additions for milestone M1 (UX foundation): detail, filters, summary, activity filters. */
import { describe, expect, it } from 'vitest';
import { db } from '../../../../db/index.js';
import { auditLogs } from '../../../../db/schema.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

type Agent = Awaited<ReturnType<typeof loginAgent>>;

async function upload(agent: Agent, title: string, reviewDate?: string) {
  const req = agent.post('/api/guidelines').field('title', title);
  if (reviewDate) req.field('reviewDate', reviewDate);
  const res = await req.attach('file', Buffer.from(`content of ${title}`), `${title}.txt`);
  expect(res.status).toBe(201);
  return res.body as { id: number };
}

describe('GET /api/guidelines/:id', () => {
  it('returns one guideline with my acknowledgment state and admin stats', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test');
    const admin = await loginAgent('admin@acme.test');
    const { id } = await upload(admin, 'Handbook');

    const res = await admin.get(`/api/guidelines/${id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      title: 'Handbook',
      version: 1,
      uploadedByEmail: 'admin@acme.test',
      acknowledgedAt: null,
      acknowledgedCount: 0,
      memberCount: 2,
    });
    expect(res.body.updatedAt).toBe(res.body.createdAt);
  });

  it('hides admin statistics from viewers', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'viewer');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');
    const { id } = await upload(admin, 'Handbook');

    const res = await member.get(`/api/guidelines/${id}`);
    expect(res.body.acknowledgedCount).toBeNull();
    expect(res.body.memberCount).toBeNull();
  });

  it('is scoped to the company and validates the id', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const a = await loginAgent('a@acme.test');
    const b = await loginAgent('b@acme.test');
    const { id } = await upload(a, 'Secret');

    expect((await b.get(`/api/guidelines/${id}`)).status).toBe(404);
    expect((await a.get('/api/guidelines/999999')).status).toBe(404);
    expect((await a.get('/api/guidelines/abc')).status).toBe(404);
  });
});

describe('GET /api/guidelines (M1 additions)', () => {
  it('sorts by last update: a new version moves a guideline to the top', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const older = await upload(agent, 'Older');
    await upload(agent, 'Newer');

    // Make sure the version upload is strictly later than both creations.
    await new Promise((r) => setTimeout(r, 20));
    await agent
      .post(`/api/guidelines/${older.id}/versions`)
      .attach('file', Buffer.from('v2'), 'v2.txt');

    const res = await agent.get('/api/guidelines');
    expect(res.body.items.map((g: { title: string }) => g.title)).toEqual(['Older', 'Newer']);
    const [top, second] = res.body.items;
    // updatedAt moved past the other guideline's creation (a real column since M2).
    expect(new Date(top.updatedAt).getTime()).toBeGreaterThan(new Date(second.createdAt).getTime());
    expect(new Date(top.updatedAt).getTime()).toBeGreaterThan(new Date(top.createdAt).getTime());
  });

  it('filters to guidelines I still need to acknowledge', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const done = await upload(agent, 'Done');
    await upload(agent, 'Pending');
    await agent.post(`/api/guidelines/${done.id}/acknowledge`);

    const res = await agent.get('/api/guidelines').query({ needsMyAck: 'true' });
    expect(res.body.total).toBe(1);
    expect(res.body.items.map((g: { title: string }) => g.title)).toEqual(['Pending']);
  });

  it('filters to guidelines whose review date has passed', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    await upload(agent, 'Overdue', '2020-01-01T00:00:00.000Z');
    await upload(agent, 'Future', '2999-01-01T00:00:00.000Z');
    await upload(agent, 'No date');

    const res = await agent.get('/api/guidelines').query({ reviewOverdue: 'true' });
    expect(res.body.items.map((g: { title: string }) => g.title)).toEqual(['Overdue']);
  });

  it('includes acknowledgment counts and member count for report viewers only', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'viewer');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');
    const { id } = await upload(admin, 'Handbook');
    await member.post(`/api/guidelines/${id}/acknowledge`);

    const adminView = await admin.get('/api/guidelines');
    expect(adminView.body.memberCount).toBe(2);
    expect(adminView.body.items[0].acknowledgedCount).toBe(1);

    const memberView = await member.get('/api/guidelines');
    expect(memberView.body.memberCount).toBeNull();
    expect(memberView.body.items[0].acknowledgedCount).toBeNull();
    expect(memberView.body.items[0].acknowledgedAt).not.toBeNull();
  });
});

describe('GET /api/guidelines/summary', () => {
  it('returns my personal counts for the company', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const a = await loginAgent('a@acme.test');
    const b = await loginAgent('b@acme.test');
    const first = await upload(a, 'One', '2020-01-01T00:00:00.000Z');
    await upload(a, 'Two');
    await upload(a, 'Three');
    await upload(b, 'Other company');
    await a.post(`/api/guidelines/${first.id}/acknowledge`);

    const res = await a.get('/api/guidelines/summary');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      total: 3,
      acknowledged: 1,
      pending: 2,
      reviewOverdue: 1,
      drafts: 0,
    });
  });
});

describe('GET /api/audit-logs (M1 filters)', () => {
  it('filters by activity type and person, and returns the current guideline title', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    const member = await createUserInCompany(company.id, 'member@acme.test');
    const admin = await loginAgent('admin@acme.test');
    const memberAgent = await loginAgent('member@acme.test');
    const { id } = await upload(admin, 'Handbook');
    await memberAgent.post(`/api/guidelines/${id}/acknowledge`);

    const guidelineEvents = await admin.get('/api/audit-logs').query({ type: 'guidelines' });
    expect(guidelineEvents.body.items.map((e: { action: string }) => e.action).sort()).toEqual([
      'guideline.acknowledged',
      'guideline.uploaded',
    ]);
    expect(
      guidelineEvents.body.items.every(
        (e: { entityTitle: string }) => e.entityTitle === 'Handbook',
      ),
    ).toBe(true);

    const byMember = await admin.get('/api/audit-logs').query({ userId: String(member.id) });
    expect(byMember.body.items.map((e: { action: string }) => e.action).sort()).toEqual([
      'guideline.acknowledged',
      'user.logged_in',
    ]);

    const signins = await admin.get('/api/audit-logs').query({ type: 'signins' });
    expect(signins.body.total).toBe(2);
  });

  it('returns a null title once the guideline is deleted', async () => {
    await createCompanyWithUser('Company A', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');
    const { id } = await upload(admin, 'Temporary');
    await admin.delete(`/api/guidelines/${id}`);

    const res = await admin.get('/api/audit-logs').query({ type: 'guidelines' });
    const deleted = res.body.items.find(
      (e: { action: string }) => e.action === 'guideline.deleted',
    );
    expect(deleted.entityTitle).toBeNull();
    expect(deleted.metadata).toEqual({ title: 'Temporary' });
  });

  it('filters by date range and rejects bad filters', async () => {
    const { company, user } = await createCompanyWithUser('Company A', 'admin@acme.test');
    const admin = await loginAgent('admin@acme.test');
    await db.insert(auditLogs).values({
      companyId: company.id,
      userId: user.id,
      action: 'company.updated',
      createdAt: new Date('2026-01-15T12:00:00.000Z'),
    });

    const inRange = await admin
      .get('/api/audit-logs')
      .query({ from: '2026-01-15T00:00:00.000Z', to: '2026-01-16T00:00:00.000Z' });
    expect(inRange.body.items.map((e: { action: string }) => e.action)).toEqual([
      'company.updated',
    ]);

    expect((await admin.get('/api/audit-logs').query({ type: 'nope' })).status).toBe(400);
    expect((await admin.get('/api/audit-logs').query({ from: 'yesterday' })).status).toBe(400);
    expect((await admin.get('/api/audit-logs').query({ userId: 'abc' })).status).toBe(404);
  });
});

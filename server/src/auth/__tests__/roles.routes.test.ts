/**
 * M4 exit criteria: every role guard has a test. Viewers get 403 on every create/edit/publish
 * endpoint; Editors edit only what they own (until category editor groups, M5); Admin-only actions
 * stay Admin-only.
 */
import { describe, expect, it } from 'vitest';
import type request from 'supertest';
import {
  createCompanyWithUser,
  createUserInCompany,
  deliverQueuedEmail,
  loginAgent,
} from '../../test/helpers.js';
import { permissionsFor } from '../permissions.js';

async function setup() {
  const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
  await createUserInCompany(company.id, 'editor@acme.test', 'editor');
  await createUserInCompany(company.id, 'viewer@acme.test', 'viewer');
  const admin = await loginAgent('admin@acme.test');
  const editor = await loginAgent('editor@acme.test');
  const viewer = await loginAgent('viewer@acme.test');
  const created = await admin
    .post('/api/guidelines')
    .field('title', 'Handbook')
    .attach('file', Buffer.from('v1'), 'h.txt');
  return { company, admin, editor, viewer, id: created.body.id as number };
}

type Call = [string, (agent: request.Agent, id: number) => request.Test];

const WRITE_ENDPOINTS: Call[] = [
  [
    'create guideline',
    (a) => a.post('/api/guidelines').field('title', 'X').attach('file', Buffer.from('x'), 'x.txt'),
  ],
  ['edit details', (a, id) => a.patch(`/api/guidelines/${id}`).send({ title: 'Y' })],
  [
    'upload & publish version',
    (a, id) => a.post(`/api/guidelines/${id}/versions`).attach('file', Buffer.from('v2'), 'h.txt'),
  ],
  [
    'save draft',
    (a, id) => a.post(`/api/guidelines/${id}/drafts`).attach('file', Buffer.from('v2'), 'h.txt'),
  ],
  ['update draft', (a, id) => a.patch(`/api/guidelines/${id}/drafts`).send({ changeSummary: 'x' })],
  ['discard draft', (a, id) => a.delete(`/api/guidelines/${id}/drafts`)],
  [
    'publish',
    (a, id) =>
      a.post(`/api/guidelines/${id}/publish`).send({ changeSummary: 'x', changeType: 'minor' }),
  ],
  ['restore version', (a, id) => a.post(`/api/guidelines/${id}/versions/1/restore`)],
  ['archive', (a, id) => a.post(`/api/guidelines/${id}/archive`)],
  ['unarchive', (a, id) => a.post(`/api/guidelines/${id}/unarchive`)],
  ['delete', (a, id) => a.delete(`/api/guidelines/${id}`)],
  ['acknowledgment report', (a, id) => a.get(`/api/guidelines/${id}/acknowledgments`)],
  ['owner candidates', (a) => a.get('/api/guidelines/owner-candidates')],
  ['create category', (a) => a.post('/api/categories').send({ name: 'New' })],
  ['team list', (a) => a.get('/api/users')],
  ['invite', (a) => a.post('/api/invitations').send({ emails: ['n@acme.test'] })],
  ['activity log', (a) => a.get('/api/audit-logs')],
  ['company settings', (a) => a.patch('/api/companies/me').send({ name: 'Evil' })],
];

describe('Viewer', () => {
  it.each(WRITE_ENDPOINTS)('gets 403 on: %s', async (_name, call) => {
    const { viewer, id } = await setup();
    expect((await call(viewer, id)).status).toBe(403);
  });

  it('can read and acknowledge', async () => {
    const { viewer, id } = await setup();
    expect((await viewer.get('/api/guidelines')).status).toBe(200);
    expect((await viewer.get(`/api/guidelines/${id}`)).body.permissions).toEqual({
      edit: false,
      archive: false,
      delete: false,
      viewReports: false,
    });
    expect((await viewer.post(`/api/guidelines/${id}/acknowledge`)).status).toBe(200);
  });
});

describe('Editor', () => {
  it("creates and publishes in their editor group's categories, including other people's guidelines there (D-10)", async () => {
    const { editor, id } = await setup();
    const own = await editor
      .post('/api/guidelines')
      .field('title', 'Mine')
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(own.status).toBe(201);
    expect(
      (
        await editor
          .post(`/api/guidelines/${own.body.id}/versions`)
          .attach('file', Buffer.from('x2'), 'x.txt')
      ).status,
    ).toBe(201);

    // The admin's guideline is in the same category: membership, not authorship, grants editing.
    expect((await editor.patch(`/api/guidelines/${id}`).send({ title: 'Y' })).status).toBe(200);
  });

  it('sees reports and the team, but cannot archive, delete, invite or manage categories', async () => {
    const { editor, id } = await setup();
    expect((await editor.get(`/api/guidelines/${id}/acknowledgments`)).status).toBe(200);
    expect((await editor.get('/api/users')).status).toBe(200);
    for (const name of [
      'archive',
      'delete',
      'invite',
      'create category',
      'activity log',
      'company settings',
    ]) {
      const [, call] = WRITE_ENDPOINTS.find(([n]) => n === name)!;
      expect((await call(editor, id)).status, name).toBe(403);
    }
  });
});

describe('permission sets', () => {
  it('match the plan (docs/roadmap/README.md §3.2)', () => {
    expect(permissionsFor('viewer')).toEqual(['guidelines.view', 'guidelines.acknowledge']);
    expect(permissionsFor('editor')).toEqual([
      'guidelines.view',
      'guidelines.acknowledge',
      'guidelines.create',
      'guidelines.edit',
      'guidelines.viewReports',
      'team.view',
    ]);
    expect(permissionsFor('admin')).toContain('team.manage');
  });
});

describe('material-change notifications', () => {
  it('emails every other active member when a material change is published with "notify"', async () => {
    const { admin, company, id } = await setup();
    const gone = await createUserInCompany(company.id, 'gone@acme.test', 'viewer');
    await admin.post(`/api/users/${gone.id}/deactivate`);

    await admin.post(`/api/guidelines/${id}/drafts`).attach('file', Buffer.from('v2'), 'h.txt');
    const res = await admin
      .post(`/api/guidelines/${id}/publish`)
      .send({ changeSummary: 'New retention rules', changeType: 'material', notify: true });
    expect(res.body.notified).toBe(2);

    const sent = await deliverQueuedEmail();
    expect(sent.map((m) => m.to).sort()).toEqual(['editor@acme.test', 'viewer@acme.test']);
    expect(sent[0].subject).toBe('Please re-read: Handbook (v2)');
    expect(sent[0].text).toContain('New retention rules');
    expect(sent[0].text).toContain(`http://app.test/company/guidelines/${id}`);
  });

  it('does not email for minor changes or when notify is off', async () => {
    const { admin, id } = await setup();
    await admin.post(`/api/guidelines/${id}/drafts`).attach('file', Buffer.from('v2'), 'h.txt');
    expect(
      (
        await admin
          .post(`/api/guidelines/${id}/publish`)
          .send({ changeSummary: 'Typo', changeType: 'minor', notify: true })
      ).body.notified,
    ).toBe(0);
    await admin.post(`/api/guidelines/${id}/drafts`).attach('file', Buffer.from('v3'), 'h.txt');
    expect(
      (
        await admin
          .post(`/api/guidelines/${id}/publish`)
          .send({ changeSummary: 'Rules', changeType: 'material' })
      ).body.notified,
    ).toBe(0);
    expect(await deliverQueuedEmail()).toHaveLength(0);
  });
});

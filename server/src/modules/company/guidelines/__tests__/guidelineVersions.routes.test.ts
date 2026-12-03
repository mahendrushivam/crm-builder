import { describe, expect, it } from 'vitest';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('guideline versions', () => {
  it('archives the previous version and bumps the version number', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('v1 content'), 'v1.txt');

    expect(uploadRes.body.version).toBe(1);

    const versionRes = await agentA
      .post(`/api/guidelines/${uploadRes.body.id}/versions`)
      .field('title', 'Handbook v2')
      .attach('file', Buffer.from('v2 content'), 'v2.txt');

    expect(versionRes.status).toBe(201);
    expect(versionRes.body.version).toBe(2);
    expect(versionRes.body.title).toBe('Handbook v2');

    const historyRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/versions`);
    expect(historyRes.status).toBe(200);
    // Since M3 the history includes the current version: v2 (published) then v1 (superseded).
    expect(
      historyRes.body.map((v: { versionNumber: number; status: string; title: string }) => [
        v.versionNumber,
        v.status,
        v.title,
      ]),
    ).toEqual([
      [2, 'published', 'Handbook v2'],
      [1, 'superseded', 'Handbook'],
    ]);
  });

  it('downloads a prior version by id', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('v1 content'), 'v1.txt');

    await agentA
      .post(`/api/guidelines/${uploadRes.body.id}/versions`)
      .field('title', 'Handbook v2')
      .attach('file', Buffer.from('v2 content'), 'v2.txt');

    const historyRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/versions`);
    const oldVersionId = historyRes.body.find(
      (v: { versionNumber: number }) => v.versionNumber === 1,
    ).id;

    const downloadRes = await agentA.get(
      `/api/guidelines/${uploadRes.body.id}/versions/${oldVersionId}/download`,
    );
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.text).toBe('v1 content');
  });

  it('clears acknowledgments when a new version is uploaded', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor');
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('v1 content'), 'v1.txt');

    await member.post(`/api/guidelines/${uploadRes.body.id}/acknowledge`);

    let listRes = await member.get('/api/guidelines');
    expect(listRes.body.items[0].acknowledgedAt).not.toBeNull();

    await admin
      .post(`/api/guidelines/${uploadRes.body.id}/versions`)
      .field('title', 'Handbook v2')
      .attach('file', Buffer.from('v2 content'), 'v2.txt');

    listRes = await member.get('/api/guidelines');
    expect(listRes.body.items[0].acknowledgedAt).toBeNull();
  });

  it("forbids an Editor outside the category's editor group from uploading a new version", async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'other@acme.test', 'editor', { editorGroup: false });
    const admin = await loginAgent('admin@acme.test');
    const other = await loginAgent('other@acme.test');

    const uploadRes = await admin
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('v1 content'), 'v1.txt');

    const versionRes = await other
      .post(`/api/guidelines/${uploadRes.body.id}/versions`)
      .field('title', 'Hijacked')
      .attach('file', Buffer.from('v2 content'), 'v2.txt');

    expect(versionRes.status).toBe(403);
  });

  it('rejects a version upload without a file', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('v1 content'), 'v1.txt');

    const versionRes = await agentA
      .post(`/api/guidelines/${uploadRes.body.id}/versions`)
      .field('title', 'No file');

    expect(versionRes.status).toBe(400);
  });
});

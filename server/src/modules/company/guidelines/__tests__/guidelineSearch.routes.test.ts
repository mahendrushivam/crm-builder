import { describe, expect, it } from 'vitest';
import { createCompanyWithUser, loginAgent } from '../../../../test/helpers.js';

describe('guideline search, pagination, preview, and review dates', () => {
  it('filters the list by a search term in the title', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    await agentA
      .post('/api/guidelines')
      .field('title', 'Employee Handbook')
      .attach('file', Buffer.from('content'), 'handbook.txt');
    await agentA
      .post('/api/guidelines')
      .field('title', 'Security Policy')
      .attach('file', Buffer.from('content'), 'policy.txt');

    const res = await agentA.get('/api/guidelines').query({ search: 'security' });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].title).toBe('Security Policy');
  });

  it('paginates the guidelines list', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    for (let i = 0; i < 3; i += 1) {
      await agentA
        .post('/api/guidelines')
        .field('title', `Doc ${i}`)
        .attach('file', Buffer.from('content'), `doc${i}.txt`);
    }

    const res = await agentA.get('/api/guidelines').query({ page: 1, pageSize: 2 });
    expect(res.body.items).toHaveLength(2);
    expect(res.body.total).toBe(3);
    expect(res.body.page).toBe(1);
    expect(res.body.pageSize).toBe(2);

    const secondPage = await agentA.get('/api/guidelines').query({ page: 2, pageSize: 2 });
    expect(secondPage.body.items).toHaveLength(1);
  });

  it('stores and returns a review date', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .field('reviewDate', '2027-01-01T00:00:00.000Z')
      .attach('file', Buffer.from('content'), 'handbook.txt');

    expect(new Date(uploadRes.body.reviewDate).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('serves the file inline for preview', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agentA = await loginAgent('a@acme.test');

    const uploadRes = await agentA
      .post('/api/guidelines')
      .field('title', 'Handbook')
      .attach('file', Buffer.from('preview content'), 'handbook.txt');

    const previewRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/preview`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers['content-disposition']).toMatch(/inline/);
    expect(previewRes.text).toBe('preview content');
  });

  it('hides another companys guideline (404)', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    await createCompanyWithUser('Company B', 'b@acme.test');
    const agentA = await loginAgent('a@acme.test');
    const agentB = await loginAgent('b@acme.test');

    const uploadRes = await agentB
      .post('/api/guidelines')
      .field('title', 'B Doc')
      .attach('file', Buffer.from('content'), 'b.txt');

    const previewRes = await agentA.get(`/api/guidelines/${uploadRes.body.id}/preview`);
    expect(previewRes.status).toBe(404);
  });
});

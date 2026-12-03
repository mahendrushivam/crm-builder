/** M6 rollout switches: environment defaults, percentages and per-company overrides. */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../app.js';
import {
  environmentDefault,
  featuresFor,
  isFeatureEnabled,
  rolloutBucket,
  setCompanyFeature,
} from '../features.js';
import {
  createCategory,
  createCompanyWithUser,
  createGroup,
  createUserInCompany,
  loginAgent,
} from '../../test/helpers.js';

describe('feature defaults', () => {
  it('is on unless the environment says otherwise', () => {
    expect(environmentDefault('scoped_access', 1, {})).toBe(true);
    expect(environmentDefault('scoped_access', 1, { FEATURE_SCOPED_ACCESS: 'off' })).toBe(false);
    expect(environmentDefault('scoped_access', 1, { FEATURE_SCOPED_ACCESS: 'ON' })).toBe(true);
    expect(() =>
      environmentDefault('scoped_access', 1, { FEATURE_SCOPED_ACCESS: 'sometimes' }),
    ).toThrow(/percentage/);
  });

  it('rolls out to a stable percentage of companies', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const on = ids.filter((id) =>
      environmentDefault('scoped_access', id, { FEATURE_SCOPED_ACCESS: '10%' }),
    );
    expect(on.length).toBeGreaterThan(70);
    expect(on.length).toBeLessThan(130);
    // Stable: the same companies every time, and growing the percentage only adds companies.
    const more = ids.filter((id) =>
      environmentDefault('scoped_access', id, { FEATURE_SCOPED_ACCESS: '50%' }),
    );
    expect(on.every((id) => more.includes(id))).toBe(true);
    expect(rolloutBucket(42)).toBe(rolloutBucket(42));
  });
});

describe('company overrides', () => {
  it('win over the default, and can be cleared', async () => {
    const { company } = await createCompanyWithUser('Acme', 'a@acme.test');
    expect(await isFeatureEnabled('scoped_access', company.id)).toBe(true);
    await setCompanyFeature(company.id, 'scoped_access', false);
    expect(await featuresFor(company.id)).toEqual({ scoped_access: false });
    await setCompanyFeature(company.id, 'scoped_access', null);
    expect(await isFeatureEnabled('scoped_access', company.id)).toBe(true);
  });
});

describe('scoped_access switched off', () => {
  it('makes restricted categories visible to everyone (M4 behaviour) and tells the client', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    await createUserInCompany(company.id, 'viewer@acme.test', 'viewer');
    const board = await createGroup(company.id, 'Board');
    const restricted = await createCategory(company.id, 'Board only', {
      visibility: 'restricted',
      accessGroupIds: [board.id],
    });
    const admin = await loginAgent('admin@acme.test');
    const created = await admin
      .post('/api/guidelines')
      .field('title', 'Board pay')
      .field('categoryId', String(restricted.id))
      .attach('file', Buffer.from('x'), 'x.txt');

    const viewer = await loginAgent('viewer@acme.test');
    expect((await viewer.get(`/api/guidelines/${created.body.id}`)).status).toBe(404);
    expect((await viewer.get('/api/auth/me')).body.features).toEqual({ scoped_access: true });

    await setCompanyFeature(company.id, 'scoped_access', false);
    expect((await viewer.get(`/api/guidelines/${created.body.id}`)).status).toBe(200);
    expect((await viewer.get('/api/auth/me')).body.features).toEqual({ scoped_access: false });
    expect((await admin.get(`/api/guidelines/${created.body.id}`)).body.memberCount).toBe(2);
    const preview = await admin.get('/api/groups/access-preview').query({ role: 'viewer' });
    expect(preview.body).toMatchObject({ enforced: false, visibleGuidelines: 1 });
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });
});

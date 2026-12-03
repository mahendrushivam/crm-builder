import { describe, expect, it } from 'vitest';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

describe('users search and pagination', () => {
  it('filters the users list by email', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    await createUserInCompany(company.id, 'alice@acme.test', 'editor');
    await createUserInCompany(company.id, 'bob@acme.test', 'editor');
    const admin = await loginAgent('admin@acme.test');

    const res = await admin.get('/api/users').query({ search: 'alice' });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].email).toBe('alice@acme.test');
  });

  it('paginates the users list', async () => {
    const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
    await createUserInCompany(company.id, 'alice@acme.test', 'editor');
    await createUserInCompany(company.id, 'bob@acme.test', 'editor');
    const admin = await loginAgent('admin@acme.test');

    const res = await admin.get('/api/users').query({ page: 1, pageSize: 2 });
    expect(res.body.items).toHaveLength(2);
    expect(res.body.total).toBe(3);
  });
});

/** M4 migration (0006): roles become admin / editor / viewer; users gain status and session version. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MigrationTestDatabase, migrationsBefore, migrationsThrough } from './migrationHarness.js';

const db = new MigrationTestDatabase('crm_builder_m4_migration_test');

beforeEach(async () => {
  await db.reset();
  await db.migrateTo(migrationsBefore('0006'));
});

afterAll(() => db.dispose());

async function seed() {
  const sql = db.client;
  const [acme] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
  const [globex] = await sql`INSERT INTO companies (name) VALUES ('Globex') RETURNING id`;
  const [category] =
    await sql`INSERT INTO guideline_categories (company_id, name) VALUES (${acme.id}, 'General') RETURNING id`;
  const user = async (companyId: number, email: string, role: string) =>
    (
      await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${companyId}, ${email}, 'x', ${role}) RETURNING id`
    )[0];

  const admin = await user(acme.id, 'admin@acme.test', 'admin');
  const author = await user(acme.id, 'author@acme.test', 'member');
  const owner = await user(acme.id, 'owner@acme.test', 'member');
  const reader = await user(acme.id, 'reader@acme.test', 'member');
  const globexAdmin = await user(globex.id, 'admin@globex.test', 'admin');

  // author created it, owner was made responsible for it; reader only read it.
  await sql`
    INSERT INTO guidelines (company_id, category_id, owner_id, created_by, uploaded_by, title, file_path, mime_type, file_size)
    VALUES (${acme.id}, ${category.id}, ${owner.id}, ${author.id}, ${author.id}, 'Handbook', 'h.txt', 'text/plain', 1)`;

  return { acme, globex, admin, author, owner, reader, globexAdmin };
}

describe('M4 migration (0006)', () => {
  it('keeps admins, makes members who work on guidelines editors and everyone else viewers', async () => {
    const { admin, author, owner, reader } = await seed();
    await db.migrateTo(migrationsThrough('0006'));

    const rows = await db.client`SELECT id, role, status, session_version FROM users ORDER BY id`;
    const roleOf = (id: number) => rows.find((r) => r.id === id)?.role;
    expect(roleOf(admin.id)).toBe('admin');
    expect(roleOf(author.id)).toBe('editor');
    expect(roleOf(owner.id)).toBe('editor');
    expect(roleOf(reader.id)).toBe('viewer');
    expect(rows.every((r) => r.status === 'active' && r.session_version === 0)).toBe(true);
  });

  it('records who became an editor, once per affected company', async () => {
    const { acme } = await seed();
    await db.migrateTo(migrationsThrough('0006'));

    const entries =
      await db.client`SELECT company_id, user_id, action, metadata FROM audit_logs WHERE action = 'team.roles_migrated'`;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      company_id: acme.id,
      user_id: null,
      action: 'team.roles_migrated',
    });
    expect(entries[0].metadata).toEqual({
      editors: [
        { id: expect.any(Number), email: 'author@acme.test' },
        { id: expect.any(Number), email: 'owner@acme.test' },
      ],
      viewerCount: 1,
    });
  });

  it('only accepts known roles and statuses, and new users default to viewer', async () => {
    const { acme } = await seed();
    await db.migrateTo(migrationsThrough('0006'));

    await expect(
      db.client`INSERT INTO users (company_id, email, password_hash, role) VALUES (${acme.id}, 'x@acme.test', 'x', 'member')`,
    ).rejects.toThrow(/users_role_check/);
    await expect(
      db.client`INSERT INTO users (company_id, email, password_hash, status) VALUES (${acme.id}, 'y@acme.test', 'x', 'gone')`,
    ).rejects.toThrow(/users_status_check/);
    const [created] =
      await db.client`INSERT INTO users (company_id, email, password_hash) VALUES (${acme.id}, 'z@acme.test', 'x') RETURNING role`;
    expect(created.role).toBe('viewer');
    const [type] = await db.client`SELECT count(*)::int AS n FROM pg_type WHERE typname = 'role'`;
    expect(type.n).toBe(0);
  });

  it('allows one open invitation per email across companies', async () => {
    const { acme, globex, admin, globexAdmin } = await seed();
    await db.migrateTo(migrationsThrough('0006'));
    const invite = (companyId: number, by: number, email: string, hash: string) =>
      db.client`INSERT INTO invitations (company_id, email, role, token_hash, invited_by, expires_at)
                VALUES (${companyId}, ${email}, 'viewer', ${hash}, ${by}, now() + interval '7 days') RETURNING id`;

    const [first] = await invite(acme.id, admin.id, 'nina@example.test', 'a'.repeat(64));
    await expect(
      invite(globex.id, globexAdmin.id, 'NINA@example.test', 'b'.repeat(64)),
    ).rejects.toThrow(/invitations_one_open_per_email/);
    await db.client`UPDATE invitations SET revoked_at = now() WHERE id = ${first.id}`;
    await expect(
      invite(globex.id, globexAdmin.id, 'nina@example.test', 'c'.repeat(64)),
    ).resolves.toHaveLength(1);
  });
});

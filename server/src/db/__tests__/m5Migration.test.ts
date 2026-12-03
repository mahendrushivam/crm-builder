/** M5 migration (0007): groups and category access; editor groups seeded so no Editor loses access. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MigrationTestDatabase, migrationsBefore, migrationsThrough } from './migrationHarness.js';

const db = new MigrationTestDatabase('crm_builder_m5_migration_test');

beforeEach(async () => {
  await db.reset();
  await db.migrateTo(migrationsBefore('0007'));
});

afterAll(() => db.dispose());

async function seed() {
  const sql = db.client;
  const [acme] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
  const category = async (name: string) =>
    (
      await sql`INSERT INTO guideline_categories (company_id, name) VALUES (${acme.id}, ${name}) RETURNING id`
    )[0];
  const user = async (email: string, role: string) =>
    (
      await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${acme.id}, ${email}, 'x', ${role}) RETURNING id`
    )[0];
  const guideline = (categoryId: number, ownerId: number, title: string) =>
    sql`INSERT INTO guidelines (company_id, category_id, owner_id, created_by, uploaded_by, title, file_path, mime_type, file_size)
        VALUES (${acme.id}, ${categoryId}, ${ownerId}, ${ownerId}, ${ownerId}, ${title}, 'f.txt', 'text/plain', 1)`;

  const security = await category('Security');
  const hr = await category('HR Policies');
  const empty = await category('Finance');
  const admin = await user('admin@acme.test', 'admin');
  const sam = await user('sam@acme.test', 'editor');
  const kim = await user('kim@acme.test', 'editor');
  await user('viewer@acme.test', 'viewer');
  await guideline(security.id, sam.id, 'Passwords');
  await guideline(security.id, kim.id, 'Laptops');
  await guideline(hr.id, kim.id, 'Leave');
  await guideline(hr.id, admin.id, 'Handbook');
  return { acme, security, hr, empty, sam, kim };
}

describe('M5 migration (0007)', () => {
  it('gives every category with Editor-owned guidelines an editor group with those Editors', async () => {
    const { security, hr, empty, sam, kim } = await seed();
    await db.migrateTo(migrationsThrough('0007'));

    const rows = await db.client`
      SELECT c.id AS category_id, g.name, array_agg(gm.user_id ORDER BY gm.user_id) AS members
      FROM category_editors ce
      JOIN guideline_categories c ON c.id = ce.category_id
      JOIN groups g ON g.id = ce.group_id
      JOIN group_members gm ON gm.group_id = g.id
      GROUP BY c.id, g.name ORDER BY g.name`;
    expect(rows).toEqual([
      { category_id: hr.id, name: 'HR Policies editors', members: [kim.id] },
      {
        category_id: security.id,
        name: 'Security editors',
        members: [sam.id, kim.id].sort((a, b) => a - b),
      },
    ]);
    // Admin-owned or empty categories get no group; everything stays visible to everyone.
    expect(rows.some((r) => r.category_id === empty.id)).toBe(false);
    const visibility = await db.client`SELECT DISTINCT visibility FROM guideline_categories`;
    expect(visibility).toEqual([{ visibility: 'everyone' }]);
  });

  it('records the groups it created in the activity log', async () => {
    const { acme } = await seed();
    await db.migrateTo(migrationsThrough('0007'));
    const [entry] =
      await db.client`SELECT company_id, action, metadata FROM audit_logs WHERE action = 'team.editor_groups_created'`;
    expect(entry).toMatchObject({ company_id: acme.id });
    expect(entry.metadata).toEqual({
      groups: [
        { name: 'HR Policies editors', members: ['kim@acme.test'] },
        { name: 'Security editors', members: ['kim@acme.test', 'sam@acme.test'] },
      ],
    });
  });

  it('enforces known visibilities and unique group names per company', async () => {
    const { acme } = await seed();
    await db.migrateTo(migrationsThrough('0007'));
    await expect(db.client`UPDATE guideline_categories SET visibility = 'secret'`).rejects.toThrow(
      /visibility_check/,
    );
    await db.client`INSERT INTO groups (company_id, name) VALUES (${acme.id}, 'Leadership')`;
    await expect(
      db.client`INSERT INTO groups (company_id, name) VALUES (${acme.id}, 'LEADERSHIP')`,
    ).rejects.toThrow(/groups_company_name_unique/);
  });
});

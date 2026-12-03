/** M2 migration (0004): categories, ownership backfill (D6), updated_at. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MigrationTestDatabase,
  at,
  migrationsBefore,
  migrationsThrough,
} from './migrationHarness.js';

const db = new MigrationTestDatabase('crm_builder_m2_migration_test');

beforeEach(async () => {
  await db.reset();
  await db.migrateTo(migrationsBefore('0004'));
});

afterAll(() => db.dispose());

describe('M2 migration (0004)', () => {
  it('puts every guideline in "General" and restores the original author as owner', async () => {
    const sql = db.client;
    const [acme] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
    const [empty] = await sql`INSERT INTO companies (name) VALUES ('Empty Co') RETURNING id`;
    const [admin] =
      await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${acme.id}, 'admin@acme.test', 'x', 'admin') RETURNING id`;
    const [author] =
      await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${acme.id}, 'author@acme.test', 'x', 'member') RETURNING id`;

    // v1 by the author, then the admin uploaded v2 (pre-M2 this made the admin the "uploader").
    const [withHistory] = await sql`
      INSERT INTO guidelines (company_id, uploaded_by, title, file_path, mime_type, file_size, version, created_at)
      VALUES (${acme.id}, ${admin.id}, 'Handbook', 'v2.txt', 'text/plain', 1, 2, ${at(0)}::timestamptz) RETURNING id`;
    await sql`
      INSERT INTO guideline_versions (guideline_id, version_number, title, file_path, mime_type, file_size, uploaded_by, created_at)
      VALUES (${withHistory.id}, 1, 'Handbook', 'v1.txt', 'text/plain', 1, ${author.id}, ${at(30)}::timestamptz)`;
    const [simple] = await sql`
      INSERT INTO guidelines (company_id, uploaded_by, title, file_path, mime_type, file_size, created_at)
      VALUES (${acme.id}, ${author.id}, 'Simple', 's.txt', 'text/plain', 1, ${at(5)}::timestamptz) RETURNING id`;

    await db.migrateTo(migrationsThrough('0004'));

    const categories =
      await sql`SELECT company_id, name, position FROM guideline_categories ORDER BY company_id`;
    expect(categories).toEqual([
      { company_id: acme.id, name: 'General', position: 0 },
      { company_id: empty.id, name: 'General', position: 0 },
    ]);

    const rows = await sql`
      SELECT g.id, c.name AS category, g.owner_id, g.created_by, g.uploaded_by, g.status, g.updated_at
      FROM guidelines g JOIN guideline_categories c ON c.id = g.category_id ORDER BY g.id`;
    expect(rows[0]).toMatchObject({
      id: withHistory.id,
      category: 'General',
      owner_id: author.id, // the author, not the last uploader (D6)
      created_by: author.id,
      uploaded_by: admin.id,
      status: 'published',
    });
    expect(new Date(rows[0].updated_at).toISOString()).toBe(at(30)); // when v2 replaced v1
    expect(rows[1]).toMatchObject({ id: simple.id, owner_id: author.id, created_by: author.id });
    expect(new Date(rows[1].updated_at).toISOString()).toBe(at(5));

    // The new columns are now required.
    await expect(
      sql`INSERT INTO guidelines (company_id, uploaded_by, title, file_path, mime_type, file_size)
          VALUES (${acme.id}, ${admin.id}, 'No category', 'x', 'text/plain', 1)`,
    ).rejects.toThrow(/null value/);
  });

  it('enforces case-insensitive unique category names per company', async () => {
    const sql = db.client;
    await db.migrateTo(migrationsThrough('0004'));
    const [acme] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
    await sql`INSERT INTO guideline_categories (company_id, name) VALUES (${acme.id}, 'Security')`;
    await expect(
      sql`INSERT INTO guideline_categories (company_id, name) VALUES (${acme.id}, 'SECURITY')`,
    ).rejects.toThrow(/guideline_categories_company_name_unique/);
  });
});

/** M6 contract migration (0008): files live only on guideline_versions; refuses if anything still depends on the old copies. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MigrationTestDatabase, migrationsBefore, migrationsThrough } from './migrationHarness.js';

const db = new MigrationTestDatabase('crm_builder_m6_migration_test');

beforeEach(async () => {
  await db.reset();
  await db.migrateTo(migrationsBefore('0008'));
});

afterAll(() => db.dispose());

async function seed() {
  const sql = db.client;
  const [company] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
  const [category] =
    await sql`INSERT INTO guideline_categories (company_id, name) VALUES (${company.id}, 'General') RETURNING id`;
  const [user] =
    await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${company.id}, 'a@acme.test', 'x', 'admin') RETURNING id`;
  const guideline = async (status: string, filePath: string) =>
    (
      await sql`INSERT INTO guidelines (company_id, category_id, owner_id, created_by, uploaded_by, title, file_path, mime_type, file_size, status, version)
                VALUES (${company.id}, ${category.id}, ${user.id}, ${user.id}, ${user.id}, 'G', ${filePath}, 'text/plain', 1, ${status}, ${status === 'draft' ? 0 : 1})
                RETURNING id`
    )[0];
  const version = async (guidelineId: number, status: string, filePath: string) =>
    (
      await sql`INSERT INTO guideline_versions (guideline_id, version_number, status, title, file_path, mime_type, file_size, uploaded_by, created_by)
                VALUES (${guidelineId}, ${status === 'draft' ? null : 1}, ${status}, 'G', ${filePath}, 'text/plain', 1, ${user.id}, ${user.id})
                RETURNING id`
    )[0];
  return { sql, guideline, version };
}

describe('M6 contract migration (0008)', () => {
  it('drops the file copies on guidelines when every guideline has its versions', async () => {
    const { sql, guideline, version } = await seed();
    const published = await guideline('published', 'p.txt');
    const v = await version(published.id, 'published', 'p.txt');
    await sql`UPDATE guidelines SET current_version_id = ${v.id} WHERE id = ${published.id}`;
    const draft = await guideline('draft', 'd.txt');
    await version(draft.id, 'draft', 'd.txt');

    await db.migrateTo(migrationsThrough('0008'));
    const columns =
      await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'guidelines'`;
    const names = columns.map((c) => c.column_name);
    for (const dropped of ['file_path', 'mime_type', 'file_size', 'version', 'uploaded_by']) {
      expect(names).not.toContain(dropped);
    }
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM guideline_versions`;
    expect(n).toBe(2);
  });

  it('refuses, changing nothing, if a published guideline has no current version', async () => {
    const { sql, guideline } = await seed();
    await guideline('published', 'orphan.txt');

    await expect(db.migrateTo(migrationsThrough('0008'))).rejects.toThrow();
    const [{ n }] =
      await sql`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'guidelines' AND column_name = 'file_path'`;
    expect(n).toBe(1);
  });
});

/** M3 migration (0005): version history becomes explicit (draft / published / superseded). */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MigrationTestDatabase,
  at,
  migrationsBefore,
  migrationsThrough,
} from './migrationHarness.js';

const db = new MigrationTestDatabase('crm_builder_m3_migration_test');

beforeEach(async () => {
  await db.reset();
  await db.migrateTo(migrationsBefore('0005'));
});

afterAll(() => db.dispose());

async function seed() {
  const sql = db.client;
  const [company] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
  const [category] =
    await sql`INSERT INTO guideline_categories (company_id, name) VALUES (${company.id}, 'General') RETURNING id`;
  const [author] =
    await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${company.id}, 'author@acme.test', 'x', 'member') RETURNING id`;
  const [admin] =
    await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${company.id}, 'admin@acme.test', 'x', 'admin') RETURNING id`;
  const [reader] =
    await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES (${company.id}, 'reader@acme.test', 'x', 'member') RETURNING id`;

  // Three versions: v1 (author, created 00:00) → replaced at 00:30 by v2 (admin) → replaced at 01:00 by v3 (admin).
  const [history] = await sql`
    INSERT INTO guidelines (company_id, category_id, owner_id, created_by, uploaded_by, title, file_path, mime_type, file_size, version, created_at)
    VALUES (${company.id}, ${category.id}, ${author.id}, ${author.id}, ${admin.id}, 'Handbook',
            '00000000-0000-0000-0000-000000000003-handbook-v3.pdf', 'application/pdf', 3, 3, ${at(0)}::timestamptz) RETURNING id`;
  await sql`
    INSERT INTO guideline_versions (guideline_id, version_number, title, file_path, mime_type, file_size, uploaded_by, created_at) VALUES
      (${history.id}, 1, 'Handbook', 'aaaaaaaa-0000-0000-0000-000000000001-handbook-v1.pdf', 'application/pdf', 1, ${author.id}, ${at(30)}::timestamptz),
      (${history.id}, 2, 'Handbook', 'aaaaaaaa-0000-0000-0000-000000000002-handbook-v2.pdf', 'application/pdf', 2, ${admin.id}, ${at(60)}::timestamptz)`;
  await sql`INSERT INTO guideline_acknowledgments (guideline_id, user_id) VALUES (${history.id}, ${reader.id}), (${history.id}, ${author.id})`;

  const [single] = await sql`
    INSERT INTO guidelines (company_id, category_id, owner_id, created_by, uploaded_by, title, file_path, mime_type, file_size, created_at)
    VALUES (${company.id}, ${category.id}, ${author.id}, ${author.id}, ${author.id}, 'Single', 's.txt', 'text/plain', 1, ${at(5)}::timestamptz) RETURNING id`;
  await sql`INSERT INTO guideline_acknowledgments (guideline_id, user_id) VALUES (${single.id}, ${reader.id})`;

  return { history, single, author, admin, reader };
}

describe('M3 migration (0005)', () => {
  it('turns the old archive into an explicit history with faithful publish dates', async () => {
    const { history, author, admin } = await seed();
    await db.migrateTo(migrationsThrough('0005'));

    const versions = await db.client`
      SELECT version_number, status, change_type, change_summary, published_by, published_at, created_by, original_filename
      FROM guideline_versions WHERE guideline_id = ${history.id} ORDER BY version_number`;
    expect(versions.map((v) => [v.version_number, v.status, v.change_type])).toEqual([
      [1, 'superseded', 'initial'],
      [2, 'superseded', 'material'],
      [3, 'published', 'material'],
    ]);
    expect(versions.map((v) => new Date(v.published_at).toISOString())).toEqual([
      at(0),
      at(30),
      at(60),
    ]);
    expect(versions.map((v) => v.published_by)).toEqual([author.id, admin.id, admin.id]);
    expect(versions[1].change_summary).toBe('Imported (before version control)');
    expect(versions.map((v) => v.original_filename)).toEqual([
      'handbook-v1.pdf',
      'handbook-v2.pdf',
      'handbook-v3.pdf',
    ]);

    const [guideline] =
      await db.client`SELECT current_version_id, ack_required_from_version, version FROM guidelines WHERE id = ${history.id}`;
    const [published] =
      await db.client`SELECT id FROM guideline_versions WHERE guideline_id = ${history.id} AND status = 'published'`;
    expect(guideline).toMatchObject({
      current_version_id: published.id,
      ack_required_from_version: 3,
      version: 3,
    });
  });

  it('keeps every existing acknowledgment, attached to the current version', async () => {
    const { history, single } = await seed();
    await db.migrateTo(migrationsThrough('0005'));

    const acks = await db.client`
      SELECT a.guideline_id, v.version_number, v.status FROM guideline_acknowledgments a
      JOIN guideline_versions v ON v.id = a.guideline_version_id ORDER BY a.guideline_id, a.user_id`;
    expect(acks).toEqual([
      { guideline_id: history.id, version_number: 3, status: 'published' },
      { guideline_id: history.id, version_number: 3, status: 'published' },
      { guideline_id: single.id, version_number: 1, status: 'published' },
    ]);
  });

  it('enforces one draft, one published version and unique numbers per guideline', async () => {
    const { history, author } = await seed();
    await db.migrateTo(migrationsThrough('0005'));
    const insert = (status: string, number: number | null) => db.client`
      INSERT INTO guideline_versions (guideline_id, version_number, status, title, file_path, mime_type, file_size, uploaded_by, created_by)
      VALUES (${history.id}, ${number}, ${status}, 'T', 'f', 'text/plain', 1, ${author.id}, ${author.id})`;

    await insert('draft', null);
    await expect(insert('draft', null)).rejects.toThrow(/guideline_versions_one_draft/);
    await expect(insert('published', 9)).rejects.toThrow(/guideline_versions_one_published/);
    await expect(insert('superseded', 2)).rejects.toThrow(
      /guideline_versions_guideline_version_unique/,
    );
  });
});

/**
 * Runs the real migration files against a deliberately messy database: version history
 * corrupted by the D4 race, and mixed-case / colliding emails (D7). Uses its own throwaway
 * database so it never touches the shared test database.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MigrationTestDatabase, migrationsBefore } from './migrationHarness.js';

const PRE_M0_MIGRATION_COUNT = migrationsBefore('0003'); // 0000–0002: the schema before M0
const THROUGH_M0 = migrationsBefore('0004'); // …plus 0003 itself; later migrations are tested separately

const harness = new MigrationTestDatabase('crm_builder_m0_migration_test');
let client: MigrationTestDatabase['client'];

async function migrateTo(count: number) {
  await harness.migrateTo(count);
}

beforeEach(async () => {
  await harness.reset();
  client = harness.client;
  await migrateTo(PRE_M0_MIGRATION_COUNT);
});

afterAll(() => harness.dispose());

async function seedCompanyAndUser(email = 'Alice@Example.COM') {
  const [company] = await client`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
  const [user] = await client`
    INSERT INTO users (company_id, email, password_hash, role) VALUES (${company.id}, ${email}, 'x', 'admin') RETURNING id`;
  return { companyId: company.id as number, userId: user.id as number };
}

async function insertGuideline(
  companyId: number,
  userId: number,
  title: string,
  currentVersion: number,
) {
  const [g] = await client`
    INSERT INTO guidelines (company_id, uploaded_by, title, file_path, mime_type, file_size, version)
    VALUES (${companyId}, ${userId}, ${title}, ${title + '-current.txt'}, 'text/plain', 1, ${currentVersion})
    RETURNING id`;
  return g.id as number;
}

async function insertArchived(guidelineId: number, userId: number, rows: Array<[number, string]>) {
  let minute = 0;
  for (const [versionNumber, filePath] of rows) {
    minute += 1;
    await client`
      INSERT INTO guideline_versions (guideline_id, version_number, title, file_path, mime_type, file_size, uploaded_by, created_at)
      VALUES (${guidelineId}, ${versionNumber}, 'T', ${filePath}, 'text/plain', 1, ${userId}, ${new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString()}::timestamptz)`;
  }
}

async function history(guidelineId: number) {
  const rows = await client`
    SELECT version_number, file_path FROM guideline_versions WHERE guideline_id = ${guidelineId} ORDER BY version_number`;
  const [g] = await client`SELECT version FROM guidelines WHERE id = ${guidelineId}`;
  return { archived: rows.map((r) => [r.version_number, r.file_path]), current: g.version };
}

describe('M0 migration (0003)', () => {
  it('repairs race-corrupted version history and leaves healthy guidelines untouched', async () => {
    const { companyId, userId } = await seedCompanyAndUser();

    // Exactly what 5 parallel uploads produced in the reproduction: v2 archived 4 times, current v3.
    const raced = await insertGuideline(companyId, userId, 'raced', 3);
    await insertArchived(raced, userId, [
      [1, 'f1'],
      [2, 'f2'],
      [2, 'f2'],
      [2, 'f2'],
      [2, 'f2'],
    ]);

    // Same number, *different* files: two real versions that must both be kept.
    const clashing = await insertGuideline(companyId, userId, 'clashing', 3);
    await insertArchived(clashing, userId, [
      [2, 'fa'],
      [2, 'fb'],
    ]);

    const healthy = await insertGuideline(companyId, userId, 'healthy', 3);
    await insertArchived(healthy, userId, [
      [1, 'h1'],
      [2, 'h2'],
    ]);

    await migrateTo(THROUGH_M0);

    expect(await history(raced)).toEqual({
      archived: [
        [1, 'f1'],
        [2, 'f2'],
      ],
      current: 3,
    });
    expect(await history(clashing)).toEqual({
      archived: [
        [1, 'fa'],
        [2, 'fb'],
      ],
      current: 3,
    });
    expect(await history(healthy)).toEqual({
      archived: [
        [1, 'h1'],
        [2, 'h2'],
      ],
      current: 3,
    });

    const audit = await client`
      SELECT entity_id, metadata FROM audit_logs WHERE action = 'guideline.versions_repaired' ORDER BY entity_id`;
    expect(audit.map((a) => a.entity_id)).toEqual([raced, clashing]);
    expect(audit[0].metadata).toMatchObject({
      archivedVersionsBefore: 5,
      archivedVersionsAfter: 2,
      currentVersion: 3,
    });

    // The new unique index now guards against recurrence.
    await expect(insertArchived(healthy, userId, [[1, 'dup']])).rejects.toThrow(
      /guideline_versions_guideline_version_unique/,
    );
  });

  it('lower-cases emails and enforces case-insensitive uniqueness', async () => {
    const { companyId } = await seedCompanyAndUser('  Alice@Example.COM ');

    await migrateTo(THROUGH_M0);

    const [user] = await client`SELECT email FROM users`;
    expect(user.email).toBe('alice@example.com');
    await expect(
      client`INSERT INTO users (company_id, email, password_hash) VALUES (${companyId}, 'ALICE@example.com', 'x')`,
    ).rejects.toThrow(/users_email_lower_unique/);
  });

  it('refuses to run, and changes nothing, when emails collide case-insensitively', async () => {
    const { companyId } = await seedCompanyAndUser('bob@acme.test');
    await client`INSERT INTO users (company_id, email, password_hash) VALUES (${companyId}, 'Bob@Acme.test', 'x')`;
    const raced = await insertGuideline(companyId, 1, 'raced', 3);
    await insertArchived(raced, 1, [
      [2, 'f2'],
      [2, 'f2'],
    ]);

    await expect(migrateTo(THROUGH_M0)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringContaining('bob@acme.test') }),
    });

    const emails = await client`SELECT email FROM users ORDER BY id`;
    expect(emails.map((e) => e.email)).toEqual(['bob@acme.test', 'Bob@Acme.test']);
    expect((await history(raced)).archived).toHaveLength(2);
    const [{ count }] =
      await client`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;
    expect(count).toBe(PRE_M0_MIGRATION_COUNT);
  });
});

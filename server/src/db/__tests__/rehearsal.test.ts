/** M6: the migration rehearsal copies a database, migrates it step by step and checks the result. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MigrationTestDatabase, migrationsBefore } from './migrationHarness.js';
import { formatReport, rehearse, seedLegacyData } from '../rehearsal.js';
import { journal } from '../migrationFolders.js';

const source = new MigrationTestDatabase('crm_builder_rehearsal_source');

beforeEach(async () => {
  await source.reset();
  // What production runs before this release: the schema before the M0 migration.
  await source.migrateTo(migrationsBefore('0003'));
});

afterAll(() => source.dispose());

const serverUrl = () => {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/postgres';
  return url.toString();
};

describe('migration rehearsal', () => {
  it('migrates a legacy database step by step, anonymized, and every check passes', async () => {
    await seedLegacyData(source.client, {
      companies: 3,
      usersPerCompany: 4,
      guidelinesPerCompany: 5,
      versionsPerGuideline: 3,
    });
    await source.client.end(); // a template database must have no open connections

    const report = await rehearse({
      serverUrl: serverUrl(),
      source: { kind: 'template', database: 'crm_builder_rehearsal_source' },
    });

    expect(report.error).toBeUndefined();
    expect(report.applied.map((m) => m.tag)).toEqual(
      journal()
        .entries.slice(migrationsBefore('0003'))
        .map((e) => e.tag),
    );
    expect(report.before).toMatchObject({ companies: 3, users: 12, guidelines: 15 });
    expect(report.after.guideline_versions).toBe(45); // 2 archived + the current file, per guideline
    expect(report.checks.filter((c) => !c.ok)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(formatReport(report)).toContain('# Migration rehearsal: PASSED');
  }, 120_000);

  it('reports the reason when a migration refuses to run, and keeps emails that differ only by case colliding', async () => {
    const sql = source.client;
    const [company] = await sql`INSERT INTO companies (name) VALUES ('Acme') RETURNING id`;
    await sql`INSERT INTO users (company_id, email, password_hash, role) VALUES
      (${company.id}, 'bob@acme.test', 'x', 'admin'), (${company.id}, 'Bob@Acme.test', 'x', 'member')`;
    await sql.end();

    const report = await rehearse({
      serverUrl: serverUrl(),
      source: { kind: 'template', database: 'crm_builder_rehearsal_source' },
    });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/differ only by case|case/i);
    expect(formatReport(report)).toContain('FAILED');
  }, 120_000);
});

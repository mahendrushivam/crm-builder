import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { journal, partialMigrationsFolder } from './migrationFolders.js';

/**
 * Migration rehearsal (docs/roadmap/README.md, M6): copy a database, anonymize it, apply the
 * pending migrations one at a time with timings, then check the result. Used by
 * `npm run db:rehearse` and tested in db/__tests__/rehearsal.test.ts.
 */

export type Source =
  | { kind: 'template'; database: string } // same server; needs no other connections to it
  | { kind: 'url'; url: string } // pg_dump | psql (needs the PostgreSQL client tools)
  | { kind: 'dump'; file: string }; // a plain-SQL pg_dump file, restored with psql

export interface RehearsalOptions {
  /** Any database on the server where the scratch copy is created (the admin connection). */
  serverUrl: string;
  source: Source;
  anonymize?: boolean;
  /** Keep the scratch database afterwards (for poking around). */
  keep?: boolean;
  /** Check that every version's file exists in this directory. */
  uploadDir?: string;
  log?: (line: string) => void;
}

export interface MigrationTiming {
  tag: string;
  ms: number;
}

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface RehearsalReport {
  scratchDatabase: string;
  applied: MigrationTiming[];
  alreadyApplied: number;
  before: Record<string, number>;
  after: Record<string, number>;
  checks: Check[];
  totalMs: number;
  ok: boolean;
  error?: string;
}

const COUNTED_TABLES = [
  'companies',
  'users',
  'guidelines',
  'guideline_versions',
  'guideline_acknowledgments',
  'audit_logs',
];

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

function run(command: string, args: string[], input?: NodeJS.ReadableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'inherit'] });
    if (input && child.stdin) input.pipe(child.stdin);
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)),
    );
  });
}

async function copyInto(options: RehearsalOptions, scratch: string, admin: postgres.Sql) {
  const { source } = options;
  if (source.kind === 'template') {
    await admin.unsafe(`CREATE DATABASE ${scratch} TEMPLATE ${source.database}`);
    return;
  }
  await admin.unsafe(`CREATE DATABASE ${scratch}`);
  const target = withDatabase(options.serverUrl, scratch);
  if (source.kind === 'dump') {
    await run('psql', [
      '--quiet',
      '--set',
      'ON_ERROR_STOP=1',
      '--dbname',
      target,
      '--file',
      source.file,
    ]);
    return;
  }
  const dump = spawn('pg_dump', ['--no-owner', '--no-privileges', '--dbname', source.url], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await run('psql', ['--quiet', '--set', 'ON_ERROR_STOP=1', '--dbname', target], dump.stdout);
}

async function columnExists(sql: postgres.Sql, table: string, column: string): Promise<boolean> {
  const rows =
    await sql`SELECT 1 FROM information_schema.columns WHERE table_name = ${table} AND column_name = ${column}`;
  return rows.length > 0;
}

async function tableExists(sql: postgres.Sql, table: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM information_schema.tables WHERE table_name = ${table}`;
  return rows.length > 0;
}

/**
 * Replaces personal and business content with placeholders, whatever schema version the copy is
 * at. Ids, relationships, statuses and timestamps are kept, because that's what migrations act on.
 */
export async function anonymize(sql: postgres.Sql) {
  await sql`UPDATE companies SET name = 'Company ' || id`;
  // Emails that only differ by case stay that way (the M0 migration refuses to run on them, and a
  // rehearsal must notice that), so each case-insensitive group maps to one placeholder address
  // with a different capitalisation per member.
  await sql`
    WITH grouped AS (
      SELECT id,
             min(id) OVER (PARTITION BY lower(trim(email))) AS gid,
             row_number() OVER (PARTITION BY lower(trim(email)) ORDER BY id) AS r
      FROM users)
    UPDATE users u SET email =
      upper(substring('user' || g.gid FROM 1 FOR g.r::int - 1)) || substring('user' || g.gid FROM g.r::int) || '@example.invalid'
    FROM grouped g WHERE g.id = u.id`;
  if (await columnExists(sql, 'users', 'name')) await sql`UPDATE users SET name = 'User ' || id`;
  await sql`UPDATE guidelines SET title = 'Guideline ' || id, description = NULL`;
  await sql`UPDATE guideline_versions SET title = 'Guideline version ' || id, description = NULL`;
  if (await columnExists(sql, 'guideline_versions', 'change_summary')) {
    await sql`UPDATE guideline_versions SET change_summary = CASE WHEN change_summary IS NULL THEN NULL ELSE 'Change ' || id END`;
  }
  if (await tableExists(sql, 'guideline_categories'))
    await sql`UPDATE guideline_categories SET name = 'Category ' || id`;
  if (await tableExists(sql, 'groups')) await sql`UPDATE groups SET name = 'Group ' || id`;
  if (await tableExists(sql, 'invitations')) {
    await sql`UPDATE invitations SET email = 'invitee' || id || '@example.invalid', message = NULL`;
  }
  if (await tableExists(sql, 'email_outbox')) {
    await sql`UPDATE email_outbox SET to_email = 'outbox' || id || '@example.invalid', subject = 'Redacted', payload = NULL`;
  }
  if (await tableExists(sql, 'guideline_version_texts'))
    await sql`DELETE FROM guideline_version_texts`;
  await sql`UPDATE audit_logs SET metadata = NULL`;
  await sql`DELETE FROM password_reset_tokens`;
}

async function counts(sql: postgres.Sql): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    if (!(await tableExists(sql, table))) continue;
    const [{ n }] = await sql.unsafe(`SELECT count(*)::int AS n FROM ${table}`);
    result[table] = n;
  }
  return result;
}

async function appliedMigrations(sql: postgres.Sql): Promise<number> {
  const rows =
    await sql`SELECT 1 FROM information_schema.tables WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'`;
  if (rows.length === 0) return 0;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
  return n;
}

/** Integrity checks on the fully migrated copy. */
async function check(
  sql: postgres.Sql,
  before: Record<string, number>,
  after: Record<string, number>,
  uploadDir?: string,
): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const one = async (query: postgres.PendingQuery<postgres.Row[]>) => Number((await query)[0].n);

  for (const table of ['companies', 'users', 'guidelines']) {
    add(
      `No ${table} lost`,
      after[table] === before[table],
      `${before[table]} before, ${after[table]} after`,
    );
  }
  add(
    'No acknowledgments lost',
    after.guideline_acknowledgments >= before.guideline_acknowledgments,
    `${before.guideline_acknowledgments} before, ${after.guideline_acknowledgments} after`,
  );
  const published = await one(sql`
    SELECT count(*) AS n FROM guidelines g WHERE g.status <> 'draft' AND NOT EXISTS (
      SELECT 1 FROM guideline_versions v WHERE v.id = g.current_version_id AND v.status = 'published')`);
  add(
    'Every published or archived guideline has a published current version',
    published === 0,
    `${published} without`,
  );
  const drafts = await one(sql`
    SELECT count(*) AS n FROM guidelines g WHERE g.status = 'draft' AND NOT EXISTS (
      SELECT 1 FROM guideline_versions v WHERE v.guideline_id = g.id AND v.status = 'draft')`);
  add('Every unpublished guideline has its draft', drafts === 0, `${drafts} without`);
  const gaps = await one(sql`
    SELECT count(*) AS n FROM (
      SELECT guideline_id, max(version_number) AS top, count(*) AS c FROM guideline_versions
      WHERE version_number IS NOT NULL GROUP BY guideline_id) x WHERE x.top <> x.c`);
  add(
    'Version numbers are contiguous (1..n) per guideline',
    gaps === 0,
    `${gaps} guideline(s) with gaps`,
  );
  const ackVersion = await one(
    sql`SELECT count(*) AS n FROM guideline_acknowledgments WHERE guideline_version_id IS NULL`,
  );
  add('Every acknowledgment points at a version', ackVersion === 0, `${ackVersion} without`);
  const noAdmin = await one(sql`
    SELECT count(*) AS n FROM companies c WHERE EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id)
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id AND u.role = 'admin' AND u.status = 'active')`);
  add(
    'Every company with people keeps an active Admin',
    noAdmin === 0,
    `${noAdmin} compan(ies) without`,
  );
  const roles = await sql`SELECT role, count(*)::int AS n FROM users GROUP BY role ORDER BY role`;
  add(
    'Roles are Admin / Editor / Viewer',
    roles.every((r) => ['admin', 'editor', 'viewer'].includes(r.role)),
    roles.map((r) => `${r.role}: ${r.n}`).join(', '),
  );

  if (uploadDir) {
    const files = await sql`SELECT DISTINCT file_path FROM guideline_versions`;
    const missing = files.filter((f) => !fs.existsSync(path.join(uploadDir, f.file_path)));
    add(
      'Every version file exists in the upload directory',
      missing.length === 0,
      `${missing.length} of ${files.length} missing`,
    );
  }
  return checks;
}

export async function rehearse(options: RehearsalOptions): Promise<RehearsalReport> {
  const log = options.log ?? (() => {});
  const started = Date.now();
  const scratch = `crm_rehearsal_${started}`;
  const admin = postgres(options.serverUrl, { max: 1, onnotice: () => {} });
  let sql: postgres.Sql | null = null;
  const report: RehearsalReport = {
    scratchDatabase: scratch,
    applied: [],
    alreadyApplied: 0,
    before: {},
    after: {},
    checks: [],
    totalMs: 0,
    ok: false,
  };

  try {
    log(`Copying into ${scratch}…`);
    await copyInto(options, scratch, admin);
    sql = postgres(withDatabase(options.serverUrl, scratch), { max: 1, onnotice: () => {} });

    if (options.anonymize !== false) {
      log('Anonymizing…');
      await anonymize(sql);
    }
    report.before = await counts(sql);
    report.alreadyApplied = await appliedMigrations(sql);

    const entries = journal().entries;
    for (let i = report.alreadyApplied; i < entries.length; i++) {
      const folder = partialMigrationsFolder(i + 1);
      const t0 = Date.now();
      try {
        await migrate(drizzle(sql), { migrationsFolder: folder });
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
      report.applied.push({ tag: entries[i].tag, ms: Date.now() - t0 });
      log(`  ${entries[i].tag}: ${Date.now() - t0} ms`);
    }

    report.after = await counts(sql);
    report.checks = await check(sql, report.before, report.after, options.uploadDir);
    report.ok = report.checks.every((c) => c.ok);
  } catch (err) {
    const cause = (err as { cause?: { message?: string; hint?: string } }).cause;
    report.error = [cause?.message ?? (err as Error).message, cause?.hint]
      .filter(Boolean)
      .join(' · ');
    report.ok = false;
  } finally {
    await sql?.end();
    if (!options.keep) await admin.unsafe(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
    await admin.end();
    report.totalMs = Date.now() - started;
  }
  return report;
}

export function formatReport(report: RehearsalReport): string {
  const lines = [
    `# Migration rehearsal: ${report.ok ? 'PASSED' : 'FAILED'}`,
    '',
    `Scratch database: \`${report.scratchDatabase}\` · total ${(report.totalMs / 1000).toFixed(1)} s · ${report.alreadyApplied} migration(s) already applied`,
    '',
  ];
  if (report.error) lines.push(`**Error:** ${report.error}`, '');
  if (report.applied.length) {
    lines.push('| Migration | Time |', '| --- | ---: |');
    for (const m of report.applied) lines.push(`| ${m.tag} | ${m.ms} ms |`);
    lines.push('');
  }
  if (Object.keys(report.before).length) {
    lines.push('| Table | Before | After |', '| --- | ---: | ---: |');
    for (const table of Object.keys({ ...report.before, ...report.after })) {
      lines.push(`| ${table} | ${report.before[table] ?? '—'} | ${report.after[table] ?? '—'} |`);
    }
    lines.push('');
  }
  for (const c of report.checks) lines.push(`- ${c.ok ? '✅' : '❌'} ${c.name} (${c.detail})`);
  return lines.join('\n');
}

/**
 * Fills an empty database at the *pre-M0* schema (what production runs before this release) with
 * realistic, deliberately messy data, for timing rehearsals: several versions per guideline,
 * acknowledgments, admins and members.
 */
export async function seedLegacyData(
  sql: postgres.Sql,
  sizes: {
    companies: number;
    usersPerCompany: number;
    guidelinesPerCompany: number;
    versionsPerGuideline: number;
  },
) {
  const { companies, usersPerCompany, guidelinesPerCompany, versionsPerGuideline } = sizes;
  await sql`INSERT INTO companies (name) SELECT 'Company ' || i FROM generate_series(1, ${companies}) i`;
  await sql`
    INSERT INTO users (company_id, email, password_hash, role)
    SELECT c.id, 'user' || c.id || '-' || i || '@example.invalid', 'x', CASE WHEN i = 1 THEN 'admin'::role ELSE 'member'::role END
    FROM companies c, generate_series(1, ${usersPerCompany}) i`;
  await sql`
    INSERT INTO guidelines (company_id, uploaded_by, title, file_path, mime_type, file_size, version, created_at)
    SELECT c.id, (SELECT min(u.id) + (i % ${usersPerCompany}) FROM users u WHERE u.company_id = c.id),
           'Guideline ' || i, 'g-' || c.id || '-' || i || '-v' || ${versionsPerGuideline} || '.pdf', 'application/pdf', 1000, ${versionsPerGuideline},
           now() - (i || ' days')::interval
    FROM companies c, generate_series(1, ${guidelinesPerCompany}) i`;
  if (versionsPerGuideline > 1) {
    await sql`
      INSERT INTO guideline_versions (guideline_id, version_number, title, file_path, mime_type, file_size, uploaded_by, created_at)
      SELECT g.id, v, g.title, 'g-' || g.company_id || '-' || g.id || '-v' || v || '.pdf', 'application/pdf', 1000, g.uploaded_by,
             g.created_at + (v || ' hours')::interval
      FROM guidelines g, generate_series(1, ${versionsPerGuideline - 1}) v`;
  }
  // Roughly two thirds of people acknowledged each guideline.
  await sql`
    INSERT INTO guideline_acknowledgments (guideline_id, user_id, acknowledged_at)
    SELECT g.id, u.id, g.created_at + interval '1 day'
    FROM guidelines g JOIN users u ON u.company_id = g.company_id
    WHERE (g.id + u.id) % 3 <> 0`;
}

/**
 * Rehearses the pending migrations on a copy of a database (docs/roadmap/README.md, M6).
 *
 *   npm run db:rehearse --workspace server -- --from-url postgresql://…/prod_copy   # pg_dump | psql
 *   npm run db:rehearse --workspace server -- --from-dump ./prod.sql                # plain-SQL dump
 *   npm run db:rehearse --workspace server -- --template crm_builder                # same server, idle DB
 *   npm run db:rehearse --workspace server -- --synthetic 200x25x40x3               # generated pre-M0 data
 *
 * Options: --keep (don't drop the scratch copy), --no-anonymize, --upload-dir <dir> (check files exist),
 * --report <file.md>. The scratch database is created on the server in DATABASE_URL.
 * Exits non-zero if a migration fails or a check fails. Never modifies the source database.
 */
import fs from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { formatReport, rehearse, seedLegacyData, type Source } from '../db/rehearsal.js';
import { migrationsBeforeTag, partialMigrationsFolder } from '../db/migrationFolders.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const serverUrl = process.env.DATABASE_URL;
if (!serverUrl)
  throw new Error('DATABASE_URL is required (the server to create the scratch copy on)');

let source: Source;
let cleanup: (() => Promise<void>) | null = null;

if (value('--from-url')) source = { kind: 'url', url: value('--from-url')! };
else if (value('--from-dump')) source = { kind: 'dump', file: value('--from-dump')! };
else if (value('--template')) source = { kind: 'template', database: value('--template')! };
else if (value('--synthetic')) {
  // A generated database at the pre-M0 schema, used as the template.
  const [companies, usersPerCompany, guidelinesPerCompany, versionsPerGuideline] = value(
    '--synthetic',
  )!
    .split('x')
    .map(Number);
  const name = `crm_rehearsal_source_${Date.now()}`;
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const folder = partialMigrationsFolder(migrationsBeforeTag('0003'));
  await migrate(drizzle(sql), { migrationsFolder: folder });
  fs.rmSync(folder, { recursive: true, force: true });
  console.log(
    `Generating ${companies} companies × ${usersPerCompany} people × ${guidelinesPerCompany} guidelines × ${versionsPerGuideline} versions…`,
  );
  await seedLegacyData(sql, {
    companies,
    usersPerCompany,
    guidelinesPerCompany,
    versionsPerGuideline,
  });
  await sql.end();
  source = { kind: 'template', database: name };
  cleanup = async () => {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  };
} else {
  console.error(
    'Choose a source: --from-url, --from-dump, --template or --synthetic. See the header of this file.',
  );
  process.exit(2);
}

const report = await rehearse({
  serverUrl,
  source,
  anonymize: !flag('--no-anonymize'),
  keep: flag('--keep'),
  uploadDir: value('--upload-dir'),
  log: (line) => console.log(line),
});
await cleanup?.();

const markdown = formatReport(report);
console.log(`\n${markdown}`);
if (value('--report')) fs.writeFileSync(value('--report')!, `${markdown}\n`);
process.exitCode = report.ok ? 0 : 1;

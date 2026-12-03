// Recreates the end-to-end database and applies every migration. Run by playwright.config.ts.
import { spawnSync } from 'node:child_process';
import postgres from 'postgres';

const url = new URL(process.env.DATABASE_URL);
const name = url.pathname.slice(1);
if (!/^[a-z0-9_]*e2e[a-z0-9_]*$/.test(name)) {
  // Never drop a database that isn't obviously the e2e one.
  throw new Error(`Refusing to recreate "${name}": the e2e database name must contain "e2e".`);
}

const adminUrl = new URL(url);
adminUrl.pathname = '/postgres';
const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
await admin.unsafe(`CREATE DATABASE ${name}`);
await admin.end();

const result = spawnSync('npm', ['run', 'db:migrate', '--workspace', 'server'], {
  cwd: new URL('../..', import.meta.url).pathname,
  stdio: 'inherit',
  env: process.env,
});
process.exit(result.status ?? 1);

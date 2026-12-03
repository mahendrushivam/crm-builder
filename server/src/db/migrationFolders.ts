import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The committed migrations (drizzle/). */
export const MIGRATIONS_DIR = path.resolve('drizzle');

interface JournalEntry {
  tag: string;
  when: number;
}

export function journal(dir = MIGRATIONS_DIR): { entries: JournalEntry[] } {
  return JSON.parse(fs.readFileSync(path.join(dir, 'meta/_journal.json'), 'utf8'));
}

/**
 * A temporary migrations folder containing only the first `count` migrations, so a database can be
 * migrated one step at a time (migration tests and `npm run db:rehearse`). Remove it when done.
 */
export function partialMigrationsFolder(count: number, dir = MIGRATIONS_DIR): string {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), `migrations-${count}-`));
  fs.mkdirSync(path.join(target, 'meta'));
  const j = journal(dir);
  j.entries = j.entries.slice(0, count);
  fs.writeFileSync(path.join(target, 'meta/_journal.json'), JSON.stringify(j));
  for (const entry of j.entries) {
    fs.copyFileSync(path.join(dir, `${entry.tag}.sql`), path.join(target, `${entry.tag}.sql`));
  }
  return target;
}

/** How many migrations come before the one whose tag starts with `tagPrefix` (e.g. '0003'). */
export function migrationsBeforeTag(tagPrefix: string, dir = MIGRATIONS_DIR): number {
  const index = journal(dir).entries.findIndex((e) => e.tag.startsWith(tagPrefix));
  if (index < 0) throw new Error(`No migration ${tagPrefix}`);
  return index;
}

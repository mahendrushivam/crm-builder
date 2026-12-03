/**
 * Helpers for migration tests: a throwaway database that can be migrated to any point in history,
 * so each migration is tested against data shaped like the previous schema.
 */
import fs from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { MIGRATIONS_DIR, journal, partialMigrationsFolder } from '../migrationFolders.js';

/** Index (count) of the migration with the given tag prefix, e.g. '0004' → 4 migrations before it. */
export function migrationsBefore(tagPrefix: string): number {
  const index = journal().entries.findIndex((e) => e.tag.startsWith(tagPrefix));
  if (index < 0) throw new Error(`No migration ${tagPrefix}`);
  return index;
}

/** Count of migrations up to and including the one with this tag prefix (to test it in isolation). */
export function migrationsThrough(tagPrefix: string): number {
  return migrationsBefore(tagPrefix) + 1;
}

export class MigrationTestDatabase {
  client!: postgres.Sql;
  private admin: postgres.Sql;
  private folders: string[] = [];

  constructor(private readonly name: string) {
    const adminUrl = new URL(process.env.DATABASE_URL!);
    adminUrl.pathname = '/postgres';
    this.admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
  }

  /** Fresh database. */
  async reset() {
    await this.client?.end();
    await this.admin.unsafe(`DROP DATABASE IF EXISTS ${this.name} WITH (FORCE)`);
    await this.admin.unsafe(`CREATE DATABASE ${this.name}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${this.name}`;
    this.client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  }

  /** Apply the first `count` migrations (or all of them). */
  async migrateTo(count?: number) {
    const folder = count === undefined ? MIGRATIONS_DIR : partialMigrationsFolder(count);
    if (count !== undefined) this.folders.push(folder);
    await migrate(drizzle(this.client), { migrationsFolder: folder });
  }

  async dispose() {
    await this.client?.end();
    await this.admin.unsafe(`DROP DATABASE IF EXISTS ${this.name} WITH (FORCE)`);
    await this.admin.end();
    for (const folder of this.folders) fs.rmSync(folder, { recursive: true, force: true });
  }
}

export const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

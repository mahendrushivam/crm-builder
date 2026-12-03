import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { migrationClient } from './index.js';

const db = drizzle(migrationClient);

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('Migrations applied.');
} catch (err) {
  // Drizzle wraps the Postgres error and prints the whole SQL text; surface the part an
  // operator needs (our data-safety checks raise with a message and a hint).
  const cause = (err as { cause?: { message?: string; hint?: string } }).cause;
  console.error(
    '\nMigration failed. Nothing was applied (all pending migrations run in one transaction).',
  );
  console.error(`Reason: ${cause?.message ?? (err as Error).message}`);
  if (cause?.hint) console.error(`Next step: ${cause.hint}`);
  process.exitCode = 1;
} finally {
  await migrationClient.end();
}

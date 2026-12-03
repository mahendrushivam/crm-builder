import fs from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

const TEST_DATABASE_URL = 'postgresql://crm:crm_password@localhost:5432/crm_builder_test';
const UPLOAD_DIR = './uploads-test';

export default async function globalSetup() {
  const client = postgres(TEST_DATABASE_URL, { max: 1 });
  const db = drizzle(client);

  await migrate(db, { migrationsFolder: './drizzle' });
  await client.end();

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  return async () => {
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  };
}

import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { env } from '../env.js';
import * as schema from './schema.js';

export const migrationClient = postgres(env.databaseUrl, { max: 1 });
export const queryClient = postgres(env.databaseUrl);

export const db = drizzle(queryClient, { schema });

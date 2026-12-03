/**
 * Pre-flight for the M0 migration (defect D7): lists accounts whose emails differ only by
 * case/whitespace. The migration refuses to run while any exist, because deciding which
 * account survives is a business decision. Usage: npm run db:check-emails --workspace server
 */
import { sql } from 'drizzle-orm';
import { db, queryClient } from '../db/index.js';

const rows = await db.execute<{
  normalized: string;
  id: number;
  email: string;
  company_id: number;
  role: string;
  created_at: Date;
  guidelines_uploaded: number;
}>(sql`
  SELECT lower(trim(u.email)) AS normalized, u.id, u.email, u.company_id, u.role, u.created_at,
         (SELECT count(*)::int FROM guidelines g WHERE g.uploaded_by = u.id) AS guidelines_uploaded
  FROM users u
  WHERE lower(trim(u.email)) IN (
    SELECT lower(trim(email)) FROM users GROUP BY 1 HAVING count(*) > 1
  )
  ORDER BY normalized, u.created_at
`);

if (rows.length === 0) {
  console.log('OK: no case-insensitive email collisions. The M0 migration can run.');
} else {
  console.log('Email collisions found. Resolve each group before running the M0 migration:\n');
  let current = '';
  for (const row of rows) {
    if (row.normalized !== current) {
      current = row.normalized;
      console.log(`  ${current}`);
    }
    console.log(
      `    user #${row.id}  "${row.email}"  company #${row.company_id}  ${row.role}  created ${new Date(row.created_at).toISOString()}  guidelines uploaded: ${row.guidelines_uploaded}`,
    );
  }
  console.log('\nSee docs/roadmap/runbooks/m0-release.md ("Resolving email collisions").');
  process.exitCode = 1;
}

await queryClient.end();

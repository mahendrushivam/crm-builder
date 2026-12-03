import bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { db, queryClient } from './index.js';
import { companies, users } from './schema.js';

const COMPANY_NAME = 'Acme Inc';
const ADMIN_EMAIL = 'admin@acme.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'password123';

async function seed() {
  let [company] = await db.select().from(companies).where(eq(companies.name, COMPANY_NAME));

  if (!company) {
    [company] = await db.insert(companies).values({ name: COMPANY_NAME }).returning();
    console.log(`Created company "${company.name}" (id ${company.id})`);
  }

  const [existingUser] = await db.select().from(users).where(eq(users.email, ADMIN_EMAIL));

  if (!existingUser) {
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await db.insert(users).values({
      companyId: company.id,
      email: ADMIN_EMAIL,
      passwordHash,
      role: 'admin',
    });
    console.log('Seeded admin user:');
    console.log(`  email:    ${ADMIN_EMAIL}`);
    console.log(`  password: ${ADMIN_PASSWORD}`);
  } else {
    console.log('Admin user already exists, skipping.');
  }

  await queryClient.end();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});

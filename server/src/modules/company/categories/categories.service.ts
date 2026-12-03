import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { guidelineCategories } from '../../../db/schema.js';
import { HttpError } from '../../../lib/http.js';

export const DEFAULT_CATEGORY_NAME = 'General';

type Db = typeof db;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * The company's default category (the first by position). Every company gets "General" at sign-up
 * and in the M2 migration; it is also created lazily here so no upload can fail for lack of one.
 */
export async function getOrCreateDefaultCategory(companyId: number, executor: Db | Tx = db) {
  const [first] = await executor
    .select()
    .from(guidelineCategories)
    .where(eq(guidelineCategories.companyId, companyId))
    .orderBy(asc(guidelineCategories.position), asc(guidelineCategories.id))
    .limit(1);
  if (first) return first;

  const [created] = await executor
    .insert(guidelineCategories)
    .values({ companyId, name: DEFAULT_CATEGORY_NAME, position: 0 })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  // Lost a race with a concurrent request: read the row it created.
  const [existing] = await executor
    .select()
    .from(guidelineCategories)
    .where(
      and(
        eq(guidelineCategories.companyId, companyId),
        sql`lower(${guidelineCategories.name}) = lower(${DEFAULT_CATEGORY_NAME})`,
      ),
    );
  return existing;
}

/** Resolves a category id from user input, making sure it belongs to the company (404 otherwise). */
export async function requireCompanyCategory(companyId: number, categoryId: number) {
  const [category] = await db
    .select()
    .from(guidelineCategories)
    .where(
      and(eq(guidelineCategories.id, categoryId), eq(guidelineCategories.companyId, companyId)),
    );
  if (!category) throw new HttpError(400, 'Category not found');
  return category;
}

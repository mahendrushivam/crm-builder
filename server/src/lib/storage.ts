import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { guidelineVersions } from '../db/schema.js';
import { getFileStore } from './fileStore.js';

/** Files belong to versions (M6); a file is in use while any version row points at it. */
async function isReferenced(filePath: string): Promise<boolean> {
  const [archived] = await db
    .select({ id: guidelineVersions.id })
    .from(guidelineVersions)
    .where(eq(guidelineVersions.filePath, filePath))
    .limit(1);
  return Boolean(archived);
}

/**
 * Deletes stored uploads that are no longer referenced by any version row.
 * Call it *after* the database transaction that removed the rows has committed, so a
 * rollback can never leave a row pointing at a deleted file (defect D5).
 * Failures are logged, not thrown: a leftover file is recoverable with `npm run uploads:audit`.
 */
export async function deleteUnreferencedFiles(filePaths: string[]): Promise<void> {
  for (const filePath of new Set(filePaths)) {
    try {
      if (await isReferenced(filePath)) continue;
      await getFileStore().remove(filePath);
    } catch (err) {
      console.error(`Failed to delete stored file ${filePath}:`, err);
    }
  }
}

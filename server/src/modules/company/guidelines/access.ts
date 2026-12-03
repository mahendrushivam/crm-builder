import type { Request } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { guidelineVersions, guidelines } from '../../../db/schema.js';
import { canSeeGuideline, scopeFor } from '../../../auth/scope.js';
import { HttpError } from '../../../lib/http.js';
import { parseId } from '../../../lib/validate.js';

export type GuidelineRow = typeof guidelines.$inferSelect;

/**
 * Loads a guideline the signed-in user may see (auth/scope.ts decides). Every single-guideline
 * endpoint goes through here. Anything they can't see is a 404, including guidelines of other
 * companies and of restricted categories, so a response never confirms that it exists.
 */
export async function loadGuidelineForUser(req: Request, param = 'id'): Promise<GuidelineRow> {
  const id = parseId(req.params[param]);
  const [row] = await db.select().from(guidelines).where(eq(guidelines.id, id));

  if (!row || !canSeeGuideline(await scopeFor(req), row)) throw new HttpError(404, 'Not found');
  return row;
}

/**
 * The version whose file people see for this guideline: the published one, or the draft of a
 * never-published guideline (only its editors get this far).
 */
export async function shownVersion(guideline: GuidelineRow) {
  const [version] = await db
    .select()
    .from(guidelineVersions)
    .where(
      guideline.currentVersionId
        ? eq(guidelineVersions.id, guideline.currentVersionId)
        : and(
            eq(guidelineVersions.guidelineId, guideline.id),
            eq(guidelineVersions.status, 'draft'),
          ),
    );
  if (!version) throw new HttpError(404, 'Not found');
  return version;
}

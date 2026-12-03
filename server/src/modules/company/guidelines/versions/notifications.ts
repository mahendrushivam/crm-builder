import { and, eq, ne, sql } from 'drizzle-orm';
import { db } from '../../../../db/index.js';
import {
  companies,
  users,
  type guidelineVersions,
  type guidelines,
} from '../../../../db/schema.js';
import type { PermissionSubject } from '../../../../auth/permissions.js';
import { userCanSeeCategorySql } from '../../../../auth/scope.js';
import { isFeatureEnabled } from '../../../../lib/features.js';
import { mailConfig } from '../../../../env.js';
import { displayName } from '../../../../lib/displayName.js';
import { enqueueEmail, nudgeOutbox } from '../../../../lib/mail/outbox.js';
import { guidelineChangeEmail } from '../../../../lib/mail/templates.js';

/**
 * Emails everyone who must (re-)acknowledge a guideline after a material change or a first publish
 * (plan §3.3, "Notify people" in the publish drawer). Queued through the outbox in one transaction.
 * Only people who can see the guideline's category are notified (M5). Returns how many were queued.
 */
export async function notifyMaterialChange(params: {
  user: PermissionSubject;
  guideline: typeof guidelines.$inferSelect;
  version: typeof guidelineVersions.$inferSelect;
}): Promise<number> {
  const { user, guideline, version } = params;
  if (version.changeType === 'minor' || version.versionNumber === null) return 0;

  // Everyone else who can see it: active, same company, and with access to its category (M5).
  const recipients = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(
      and(
        eq(users.companyId, guideline.companyId),
        eq(users.status, 'active'),
        ne(users.id, user.id),
        userCanSeeCategorySql(
          { id: sql`"users"."id"`, role: sql`"users"."role"` },
          guideline.categoryId,
          await isFeatureEnabled('scoped_access', guideline.companyId),
        ),
      ),
    );
  if (recipients.length === 0) return 0;

  const [company] = await db
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, guideline.companyId));
  const [publisher] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, user.id));
  // The guideline page shows the re-acknowledge banner with a "See what changed" link.
  const url = `${mailConfig().appBaseUrl}/company/guidelines/${guideline.id}`;

  await db.transaction(async (tx) => {
    for (const recipient of recipients) {
      await enqueueEmail(tx, {
        companyId: guideline.companyId,
        kind: 'guideline_change',
        to: recipient.email,
        related: { type: 'guideline', id: guideline.id },
        message: guidelineChangeEmail({
          companyName: company.name,
          recipientName: displayName(recipient),
          guidelineTitle: version.title,
          versionNumber: version.versionNumber!,
          changeType: version.changeType === 'initial' ? 'initial' : 'material',
          changeSummary: version.changeSummary,
          publisherName: publisher ? displayName(publisher) : 'A colleague',
          dueAt: guideline.ackDueAt,
          url,
        }),
      });
    }
  });
  nudgeOutbox();
  return recipients.length;
}

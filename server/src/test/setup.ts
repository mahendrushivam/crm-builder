import { afterAll, afterEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db, queryClient } from '../db/index.js';
import { resetRateLimits } from '../lib/rateLimit.js';
import { mailbox } from './helpers.js';

afterEach(async () => {
  resetRateLimits();
  mailbox().reset();
  await db.execute(
    sql`TRUNCATE companies, users, guideline_categories, guidelines, guideline_versions, guideline_version_texts, guideline_acknowledgments, audit_logs, password_reset_tokens, invitations, email_outbox, groups, group_members, category_access, category_editors, invitation_groups, company_features RESTART IDENTITY CASCADE`,
  );
});

afterAll(async () => {
  await queryClient.end();
});

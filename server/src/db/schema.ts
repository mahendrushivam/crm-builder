import {
  pgTable,
  serial,
  varchar,
  text,
  integer,
  timestamp,
  uniqueIndex,
  index,
  jsonb,
  char,
  boolean,
  bigserial,
  check,
  primaryKey,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import type { Role } from '../auth/permissions.js';

export const USER_STATUSES = ['active', 'deactivated'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-company feature switches for staged rollouts (M6). A row overrides the environment default
 * (FEATURE_<NAME> = on | off | <percent>%). See lib/features.ts.
 */
export const companyFeatures = pgTable(
  'company_features',
  {
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    feature: varchar('feature', { length: 64 }).notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.companyId, table.feature] }),
  }),
);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    /** admin | editor | viewer (M4). A varchar + CHECK rather than a pg enum, so roles can be added in one migration. */
    role: varchar('role', { length: 16 }).$type<Role>().notNull().default('viewer'),
    name: varchar('name', { length: 120 }),
    /** Deactivated users can't sign in; their history (authorship, acknowledgments) is kept. */
    status: varchar('status', { length: 16 }).$type<UserStatus>().notNull().default('active'),
    /** Bumped to sign the user out everywhere (deactivation, password change). Carried in the JWT as `sv`. */
    sessionVersion: integer('session_version').notNull().default(0),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // Case-insensitive uniqueness (defect D7). Emails are also stored lower-cased.
    emailLowerUnique: uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    // Team lists, audiences and acknowledgment denominators are all per company (M6 index review).
    companyIdx: index('users_company_idx').on(table.companyId, table.status),
    roleCheck: check('users_role_check', sql`${table.role} in ('admin', 'editor', 'viewer')`),
    statusCheck: check('users_status_check', sql`${table.status} in ('active', 'deactivated')`),
  }),
);

export const guidelineCategories = pgTable(
  'guideline_categories',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    position: integer('position').notNull().default(0),
    /** everyone: the whole company. restricted: only the category's access and editor groups (M5). Admins see all. */
    visibility: varchar('visibility', { length: 16 })
      .$type<CategoryVisibility>()
      .notNull()
      .default('everyone'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyNameUnique: uniqueIndex('guideline_categories_company_name_unique').on(
      table.companyId,
      sql`lower(${table.name})`,
    ),
    visibilityCheck: check(
      'guideline_categories_visibility_check',
      sql`${table.visibility} in ('everyone', 'restricted')`,
    ),
  }),
);

export const CATEGORY_VISIBILITIES = ['everyone', 'restricted'] as const;
export type CategoryVisibility = (typeof CATEGORY_VISIBILITIES)[number];

/** Groups of people (e.g. Engineering, Leadership). They decide which categories someone can see and edit (M5). */
export const groups = pgTable(
  'groups',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyNameUnique: uniqueIndex('groups_company_name_unique').on(
      table.companyId,
      sql`lower(${table.name})`,
    ),
  }),
);

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: integer('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.groupId, table.userId] }),
    userIdx: index('group_members_user_idx').on(table.userId),
  }),
);

/** Who can *see* a restricted category. */
export const categoryAccess = pgTable(
  'category_access',
  {
    categoryId: integer('category_id')
      .notNull()
      .references(() => guidelineCategories.id, { onDelete: 'cascade' }),
    groupId: integer('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.categoryId, table.groupId] }),
    groupIdx: index('category_access_group_idx').on(table.groupId),
  }),
);

/** Who can *edit* a category's guidelines (Editors in these groups; D-10). Membership also grants visibility. */
export const categoryEditors = pgTable(
  'category_editors',
  {
    categoryId: integer('category_id')
      .notNull()
      .references(() => guidelineCategories.id, { onDelete: 'cascade' }),
    groupId: integer('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.categoryId, table.groupId] }),
    groupIdx: index('category_editors_group_idx').on(table.groupId),
  }),
);

/** draft = never published yet (visible only to people who can edit it). */
export const GUIDELINE_STATUSES = ['draft', 'published', 'archived'] as const;
export type GuidelineStatus = (typeof GUIDELINE_STATUSES)[number];

export const guidelines = pgTable(
  'guidelines',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => guidelineCategories.id),
    /** Person accountable for the guideline; decides who may edit it (not the last uploader). */
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    /** Current title and description (the published version's, or the draft's until first publish). */
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    status: varchar('status', { length: 16 })
      .$type<GuidelineStatus>()
      .notNull()
      .default('published'),
    /** The current published version: its file is what people read (null until first publish). */
    currentVersionId: integer('current_version_id').references(
      (): AnyPgColumn => guidelineVersions.id,
    ),
    /** People are "up to date" if they acknowledged this version number or later (latest *material* change). */
    ackRequiredFromVersion: integer('ack_required_from_version').notNull().default(1),
    /** Optional deadline for acknowledging the latest material change. */
    ackDueAt: timestamp('ack_due_at', { withTimezone: true }),
    reviewDate: timestamp('review_date', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyCategoryStatusIdx: index('guidelines_company_category_status_idx').on(
      table.companyId,
      table.categoryId,
      table.status,
    ),
    // The library's default order (M6 index review).
    companyStatusUpdatedIdx: index('guidelines_company_status_updated_idx').on(
      table.companyId,
      table.status,
      table.updatedAt.desc(),
    ),
  }),
);

export const guidelineVersions = pgTable(
  'guideline_versions',
  {
    id: serial('id').primaryKey(),
    guidelineId: integer('guideline_id')
      .notNull()
      .references(() => guidelines.id, { onDelete: 'cascade' }),
    /** Assigned when published; null while a draft (so discarded drafts never leave gaps). */
    versionNumber: integer('version_number'),
    status: varchar('status', { length: 16 })
      .$type<VersionStatus>()
      .notNull()
      .default('superseded'),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    filePath: text('file_path').notNull(),
    originalFilename: text('original_filename'),
    sha256: char('sha256', { length: 64 }),
    mimeType: varchar('mime_type', { length: 127 }).notNull(),
    fileSize: integer('file_size').notNull(),
    changeSummary: text('change_summary'),
    changeType: varchar('change_type', { length: 16 }).$type<ChangeType>(),
    restoredFromVersionId: integer('restored_from_version_id').references(
      (): AnyPgColumn => guidelineVersions.id,
    ),
    /** Uploader of this version's file. */
    uploadedBy: integer('uploaded_by')
      .notNull()
      .references(() => users.id),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    publishedBy: integer('published_by').references(() => users.id),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // Database-level guard against duplicate version numbers (defect D4).
    guidelineVersionUnique: uniqueIndex('guideline_versions_guideline_version_unique')
      .on(table.guidelineId, table.versionNumber)
      .where(sql`${table.versionNumber} IS NOT NULL`),
    oneDraft: uniqueIndex('guideline_versions_one_draft')
      .on(table.guidelineId)
      .where(sql`${table.status} = 'draft'`),
    onePublished: uniqueIndex('guideline_versions_one_published')
      .on(table.guidelineId)
      .where(sql`${table.status} = 'published'`),
  }),
);

export const VERSION_STATUSES = ['draft', 'published', 'superseded'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];
export const CHANGE_TYPES = ['initial', 'minor', 'material'] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

/** Text extracted from a version's file, used for "compare versions". */
export const guidelineVersionTexts = pgTable('guideline_version_texts', {
  versionId: integer('version_id')
    .primaryKey()
    .references(() => guidelineVersions.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  truncated: boolean('truncated').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const guidelineAcknowledgments = pgTable(
  'guideline_acknowledgments',
  {
    id: serial('id').primaryKey(),
    guidelineId: integer('guideline_id')
      .notNull()
      .references(() => guidelines.id, { onDelete: 'cascade' }),
    /** The exact version acknowledged. Acknowledgments are never deleted (full history). */
    guidelineVersionId: integer('guideline_version_id')
      .notNull()
      .references(() => guidelineVersions.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    versionUserUnique: uniqueIndex('guideline_acknowledgments_version_user_unique').on(
      table.guidelineVersionId,
      table.userId,
    ),
    guidelineUserIdx: index('guideline_acknowledgments_guideline_user_idx').on(
      table.guidelineId,
      table.userId,
    ),
  }),
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 127 }).notNull(),
    entityType: varchar('entity_type', { length: 63 }),
    entityId: integer('entity_id'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    // The activity page lists a company's newest entries first (M6 index review).
    companyCreatedIdx: index('audit_logs_company_created_idx').on(
      table.companyId,
      table.createdAt.desc(),
    ),
  }),
);

/** Team invitations (M4, docs/roadmap/README.md §3.4). Only a hash of the token is stored. */
export const invitations = pgTable(
  'invitations',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull(),
    role: varchar('role', { length: 16 }).$type<Role>().notNull(),
    message: text('message'),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    invitedBy: integer('invited_by')
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedUserId: integer('accepted_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** Set when the invitee declined (revoked_at is set too). */
    declinedAt: timestamp('declined_at', { withTimezone: true }),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tokenHashUnique: uniqueIndex('invitations_token_hash_unique').on(table.tokenHash),
    // One open invitation per email across all companies (one company per email, Q1).
    oneOpenInvite: uniqueIndex('invitations_one_open_per_email')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.acceptedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    companyIdx: index('invitations_company_idx').on(table.companyId),
    roleCheck: check('invitations_role_check', sql`${table.role} in ('admin', 'editor', 'viewer')`),
  }),
);

/** Groups an invitee joins when they accept. */
export const invitationGroups = pgTable(
  'invitation_groups',
  {
    invitationId: integer('invitation_id')
      .notNull()
      .references(() => invitations.id, { onDelete: 'cascade' }),
    groupId: integer('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.invitationId, table.groupId] }),
  }),
);

export const EMAIL_STATUSES = [
  'queued',
  'sending',
  'sent',
  'deferred',
  'delivered',
  'bounced',
  'blocked',
  'complained',
  'failed',
] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/**
 * Transactional outbox for email (docs/roadmap/README.md §3.5). Rows are written in the same
 * transaction as the business change and sent afterwards by the outbox worker, so a mail
 * provider outage never loses an email.
 */
export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    /** invitation | password_reset | material_change */
    kind: varchar('kind', { length: 32 }).notNull(),
    toEmail: varchar('to_email', { length: 255 }).notNull(),
    subject: text('subject').notNull(),
    /** Rendered message ({ html, text, toName, replyTo, fromName }). Cleared once sent: it can hold live links. */
    payload: jsonb('payload').$type<OutboxPayload | null>(),
    relatedType: varchar('related_type', { length: 32 }),
    relatedId: integer('related_id'),
    status: varchar('status', { length: 16 }).$type<EmailStatus>().notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    providerMessageId: text('provider_message_id'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }),
  },
  (table) => ({
    dueIdx: index('email_outbox_status_next_attempt_idx').on(table.status, table.nextAttemptAt),
    relatedIdx: index('email_outbox_related_idx').on(table.relatedType, table.relatedId),
    providerMessageUnique: uniqueIndex('email_outbox_provider_message_id_unique')
      .on(table.providerMessageId)
      .where(sql`${table.providerMessageId} IS NOT NULL`),
  }),
);

export interface OutboxPayload {
  html: string;
  text: string;
  toName?: string | null;
  replyTo?: string | null;
  fromName?: string | null;
}

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const companiesRelations = relations(companies, ({ many }) => ({
  users: many(users),
  guidelines: many(guidelines),
  guidelineCategories: many(guidelineCategories),
  auditLogs: many(auditLogs),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  company: one(companies, { fields: [users.companyId], references: [companies.id] }),
  guidelines: many(guidelines),
  passwordResetTokens: many(passwordResetTokens),
  guidelineAcknowledgments: many(guidelineAcknowledgments),
}));

export const guidelineCategoriesRelations = relations(guidelineCategories, ({ one, many }) => ({
  company: one(companies, { fields: [guidelineCategories.companyId], references: [companies.id] }),
  guidelines: many(guidelines),
}));

export const guidelinesRelations = relations(guidelines, ({ one, many }) => ({
  company: one(companies, { fields: [guidelines.companyId], references: [companies.id] }),
  category: one(guidelineCategories, {
    fields: [guidelines.categoryId],
    references: [guidelineCategories.id],
  }),
  versions: many(guidelineVersions),
  acknowledgments: many(guidelineAcknowledgments),
}));

export const guidelineVersionsRelations = relations(guidelineVersions, ({ one }) => ({
  guideline: one(guidelines, {
    fields: [guidelineVersions.guidelineId],
    references: [guidelines.id],
  }),
  uploader: one(users, { fields: [guidelineVersions.uploadedBy], references: [users.id] }),
}));

export const guidelineAcknowledgmentsRelations = relations(guidelineAcknowledgments, ({ one }) => ({
  guideline: one(guidelines, {
    fields: [guidelineAcknowledgments.guidelineId],
    references: [guidelines.id],
  }),
  user: one(users, { fields: [guidelineAcknowledgments.userId], references: [users.id] }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  company: one(companies, { fields: [auditLogs.companyId], references: [companies.id] }),
  user: one(users, { fields: [auditLogs.userId], references: [users.id] }),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, { fields: [passwordResetTokens.userId], references: [users.id] }),
}));

import request from 'supertest';
import { app } from '../app.js';
import { db } from '../db/index.js';
import { and, eq } from 'drizzle-orm';
import {
  categoryAccess,
  categoryEditors,
  companies,
  groupMembers,
  groups,
  guidelineCategories,
  guidelineVersions,
  guidelines,
  users,
} from '../db/schema.js';
import { getOrCreateDefaultCategory } from '../modules/company/categories/categories.service.js';
import { hashPassword } from '../lib/password.js';
import type { Role } from '../auth/permissions.js';
import { getMailTransport, MemoryTransport } from '../lib/mail/transport.js';
import { processOutbox } from '../lib/mail/outbox.js';

export const TEST_PASSWORD = 'password123';

export async function createCompanyWithUser(companyName: string, email: string) {
  const [company] = await db.insert(companies).values({ name: companyName }).returning();
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const [user] = await db
    .insert(users)
    .values({ companyId: company.id, email, passwordHash, role: 'admin' })
    .returning();
  return { company, user };
}

/**
 * Adds someone to a company. Editors join the default category's editor group unless
 * `editorGroup: false`, so they can add and edit guidelines there (like Editors after the M5
 * migration). Tests about category scoping opt out and set up groups explicitly.
 */
export async function createUserInCompany(
  companyId: number,
  email: string,
  role: Role = 'editor',
  options: { editorGroup?: boolean } = {},
) {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const [user] = await db.insert(users).values({ companyId, email, passwordHash, role }).returning();
  if (role === 'editor' && options.editorGroup !== false) {
    const group = await defaultEditorGroup(companyId);
    await db.insert(groupMembers).values({ groupId: group.id, userId: user.id });
  }
  return user;
}

/** "<Default category> editors": the editor group of the company's default category. */
export async function defaultEditorGroup(companyId: number) {
  const category = await getOrCreateDefaultCategory(companyId);
  const name = `${category.name} editors`;
  const [existing] = await db
    .select()
    .from(groups)
    .where(and(eq(groups.companyId, companyId), eq(groups.name, name)));
  if (existing) return existing;
  const [group] = await db.insert(groups).values({ companyId, name }).returning();
  await db.insert(categoryEditors).values({ categoryId: category.id, groupId: group.id });
  return group;
}

/** Creates a category with visibility and access/editor groups (M5 scoping tests). */
export async function createCategory(
  companyId: number,
  name: string,
  options: { visibility?: 'everyone' | 'restricted'; accessGroupIds?: number[]; editorGroupIds?: number[] } = {},
) {
  const [category] = await db
    .insert(guidelineCategories)
    .values({ companyId, name, visibility: options.visibility ?? 'everyone', position: 10 })
    .returning();
  for (const groupId of options.accessGroupIds ?? []) {
    await db.insert(categoryAccess).values({ categoryId: category.id, groupId });
  }
  for (const groupId of options.editorGroupIds ?? []) {
    await db.insert(categoryEditors).values({ categoryId: category.id, groupId });
  }
  return category;
}

export async function createGroup(companyId: number, name: string, memberIds: number[] = []) {
  const [group] = await db.insert(groups).values({ companyId, name }).returning();
  for (const userId of memberIds) await db.insert(groupMembers).values({ groupId: group.id, userId });
  return group;
}

export async function loginAgent(email: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  return agent;
}

/**
 * Inserts a published guideline and its version directly (bypassing upload), e.g. to simulate data
 * stored by older code. The file fields describe the (current) version.
 */
export async function insertGuidelineRow(
  companyId: number,
  userId: number,
  values: { title: string; filePath: string; mimeType: string; fileSize?: number },
) {
  const category = await getOrCreateDefaultCategory(companyId);
  const [row] = await db
    .insert(guidelines)
    .values({ companyId, categoryId: category.id, ownerId: userId, createdBy: userId, title: values.title })
    .returning();
  const [version] = await db
    .insert(guidelineVersions)
    .values({
      guidelineId: row.id,
      versionNumber: 1,
      status: 'published',
      title: values.title,
      filePath: values.filePath,
      mimeType: values.mimeType,
      fileSize: values.fileSize ?? 0,
      changeType: 'initial',
      changeSummary: 'Initial version',
      uploadedBy: userId,
      createdBy: userId,
      publishedBy: userId,
      publishedAt: new Date(),
    })
    .returning();
  const [updated] = await db
    .update(guidelines)
    .set({ currentVersionId: version.id })
    .where(eq(guidelines.id, row.id))
    .returning();
  return updated;
}

/** The in-memory mailbox used by the test suite (MAIL_TRANSPORT=memory). */
export function mailbox(): MemoryTransport {
  const transport = getMailTransport();
  if (!(transport instanceof MemoryTransport)) throw new Error('Tests expect MAIL_TRANSPORT=memory');
  return transport;
}

/** Sends everything queued in the outbox and returns what was delivered to the test mailbox. */
export async function deliverQueuedEmail() {
  await processOutbox();
  return mailbox().sent;
}

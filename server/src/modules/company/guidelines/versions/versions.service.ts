import crypto from 'node:crypto';
import { and, desc, eq, max } from 'drizzle-orm';
import { db } from '../../../../db/index.js';
import {
  guidelineAcknowledgments,
  guidelineVersionTexts,
  guidelineVersions,
  guidelines,
  users,
  type ChangeType,
} from '../../../../db/schema.js';
import { canEditGuideline, canSeeGuideline, type AccessScope } from '../../../../auth/scope.js';
import { HttpError } from '../../../../lib/http.js';
import { getFileStore } from '../../../../lib/fileStore.js';
import { deleteUnreferencedFiles } from '../../../../lib/storage.js';
import { extractText } from './textExtraction.js';

/**
 * Version control for guidelines (docs/roadmap/README.md §3.3).
 *
 * Rules: published versions are immutable; one draft per guideline; version numbers are assigned
 * at publish time; restore copies an old version into a new draft; acknowledgments are per version
 * and never deleted. Every operation runs in one transaction holding a lock on the guideline row,
 * so concurrent drafts/publishes are serialised.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Guideline = typeof guidelines.$inferSelect;
type Version = typeof guidelineVersions.$inferSelect;

export interface UploadedFile {
  filename: string;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface DraftFields {
  title?: string;
  description?: string | null;
  changeSummary?: string | null;
  changeType?: 'minor' | 'material';
}

export async function sha256OfStoredFile(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    getFileStore()
      .createReadStream(filePath)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve())
      .on('error', reject);
  });
  return hash.digest('hex');
}

/** Locks the guideline and checks the caller may change it. */
export async function lockEditableGuideline(
  tx: Tx,
  user: AccessScope,
  guidelineId: number,
): Promise<Guideline> {
  const [row] = await tx
    .select()
    .from(guidelines)
    .where(eq(guidelines.id, guidelineId))
    .for('update');
  // Invisible means absent (other companies, restricted categories, drafts of others): 404.
  if (!row || !canSeeGuideline(user, row)) throw new HttpError(404, 'Not found');
  if (!canEditGuideline(user, row)) throw new HttpError(403, 'Forbidden');
  if (row.status === 'archived')
    throw new HttpError(409, 'Restore the guideline before changing its versions');
  return row;
}

export async function findDraft(
  tx: Tx | typeof db,
  guidelineId: number,
): Promise<Version | undefined> {
  const [draft] = await tx
    .select()
    .from(guidelineVersions)
    .where(
      and(eq(guidelineVersions.guidelineId, guidelineId), eq(guidelineVersions.status, 'draft')),
    );
  return draft;
}

/**
 * Title and description on `guidelines` follow the version people see (published, or the draft of a
 * never-published guideline). Files live only on versions (M6 dropped the old mirror columns).
 */
function mirrorOf(version: Version) {
  return { title: version.title, description: version.description };
}

/** A never-published guideline's visible content *is* its draft: keep the mirror columns in step. */
async function syncDraftOnlyMirror(tx: Tx, guideline: Guideline, draft: Version) {
  if (guideline.status !== 'draft') return;
  await tx
    .update(guidelines)
    .set({ ...mirrorOf(draft), updatedAt: new Date() })
    .where(eq(guidelines.id, guideline.id));
}

/**
 * Creates a guideline with its first version, either published right away (v1) or as an
 * unpublished draft that only people who can edit it will see.
 */
export async function createGuidelineWithVersion(params: {
  user: AccessScope;
  categoryId: number;
  title: string;
  description: string | null;
  reviewDate: Date | null;
  file: UploadedFile;
  publish: boolean;
  changeSummary?: string | null;
}) {
  const { user, file, publish } = params;
  const sha256 = await sha256OfStoredFile(file.filename);

  const result = await db.transaction(async (tx) => {
    const [guideline] = await tx
      .insert(guidelines)
      .values({
        companyId: user.companyId,
        categoryId: params.categoryId,
        ownerId: user.id,
        createdBy: user.id,
        title: params.title,
        description: params.description,
        reviewDate: params.reviewDate,
        status: publish ? 'published' : 'draft',
        ackRequiredFromVersion: 1,
      })
      .returning();

    const now = new Date();
    const [version] = await tx
      .insert(guidelineVersions)
      .values({
        guidelineId: guideline.id,
        versionNumber: publish ? 1 : null,
        status: publish ? 'published' : 'draft',
        title: params.title,
        description: params.description,
        filePath: file.filename,
        originalFilename: file.originalname,
        sha256,
        mimeType: file.mimetype,
        fileSize: file.size,
        changeType: 'initial',
        changeSummary: params.changeSummary?.trim() || 'Initial version',
        uploadedBy: user.id,
        createdBy: user.id,
        publishedBy: publish ? user.id : null,
        publishedAt: publish ? now : null,
      })
      .returning();

    const [updated] = await tx
      .update(guidelines)
      .set({ currentVersionId: publish ? version.id : null })
      .where(eq(guidelines.id, guideline.id))
      .returning();

    return { guideline: updated, version };
  });

  await storeExtractedText(result.version);
  return result;
}

/** Creates the draft, or replaces its file and/or details if one exists. */
export async function saveDraft(params: {
  user: AccessScope;
  guidelineId: number;
  file?: UploadedFile;
  fields: DraftFields;
}) {
  const { user, file, fields } = params;
  const sha256 = file ? await sha256OfStoredFile(file.filename) : null;

  const { draft, replacedFile, created } = await db.transaction(async (tx) => {
    const guideline = await lockEditableGuideline(tx, user, params.guidelineId);
    const existing = await findDraft(tx, guideline.id);
    const now = new Date();

    if (!existing) {
      if (!file) throw new HttpError(400, 'A file is required to start a new version');
      const [draft] = await tx
        .insert(guidelineVersions)
        .values({
          guidelineId: guideline.id,
          versionNumber: null,
          status: 'draft',
          title: fields.title ?? guideline.title,
          description:
            fields.description !== undefined ? fields.description : guideline.description,
          filePath: file.filename,
          originalFilename: file.originalname,
          sha256,
          mimeType: file.mimetype,
          fileSize: file.size,
          changeSummary: fields.changeSummary ?? null,
          changeType: fields.changeType ?? null,
          uploadedBy: user.id,
          createdBy: user.id,
        })
        .returning();
      await syncDraftOnlyMirror(tx, guideline, draft);
      return { draft, replacedFile: null, created: true };
    }

    const [draft] = await tx
      .update(guidelineVersions)
      .set({
        ...(file
          ? {
              filePath: file.filename,
              originalFilename: file.originalname,
              sha256,
              mimeType: file.mimetype,
              fileSize: file.size,
              uploadedBy: user.id,
            }
          : {}),
        ...(fields.title !== undefined ? { title: fields.title } : {}),
        ...(fields.description !== undefined ? { description: fields.description } : {}),
        ...(fields.changeSummary !== undefined ? { changeSummary: fields.changeSummary } : {}),
        ...(fields.changeType !== undefined ? { changeType: fields.changeType } : {}),
        updatedAt: now,
      })
      .where(eq(guidelineVersions.id, existing.id))
      .returning();

    if (file)
      await tx.delete(guidelineVersionTexts).where(eq(guidelineVersionTexts.versionId, draft.id));
    await syncDraftOnlyMirror(tx, guideline, draft);
    return { draft, replacedFile: file ? existing.filePath : null, created: false };
  });

  if (replacedFile) await deleteUnreferencedFiles([replacedFile]);
  if (file) await storeExtractedText(draft);
  return { draft, created };
}

/**
 * Discards the draft. For a guideline that was never published, the draft is the whole guideline,
 * so discarding it deletes the guideline.
 */
export async function discardDraft(user: AccessScope, guidelineId: number) {
  const { filePaths, deletedGuideline } = await db.transaction(async (tx) => {
    const guideline = await lockEditableGuideline(tx, user, guidelineId);
    const draft = await findDraft(tx, guideline.id);
    if (!draft) throw new HttpError(404, 'There is no draft');

    if (guideline.status === 'draft') {
      await tx.delete(guidelines).where(eq(guidelines.id, guideline.id));
      return { filePaths: [draft.filePath], deletedGuideline: guideline };
    }
    await tx.delete(guidelineVersions).where(eq(guidelineVersions.id, draft.id));
    return { filePaths: [draft.filePath], deletedGuideline: null };
  });

  await deleteUnreferencedFiles(filePaths);
  return { deletedGuideline };
}

export class StaleBaseVersionError extends HttpError {
  constructor(
    message: string,
    public readonly current: {
      id: number;
      versionNumber: number | null;
      publishedByEmail: string | null;
    },
  ) {
    super(409, message);
  }
}

interface PublishOptions {
  changeSummary?: string | null;
  changeType?: 'minor' | 'material';
  baseVersionId?: number;
  ackDueAt?: Date | null;
}

/**
 * Publishes `draft` inside an open transaction that already holds the guideline lock. Version
 * numbers are allocated here, under that lock, so they're contiguous even with concurrent publishers.
 */
async function publishLocked(
  tx: Tx,
  user: AccessScope,
  guideline: Guideline,
  draft: Version,
  options: PublishOptions,
) {
  if (
    options.baseVersionId !== undefined &&
    guideline.currentVersionId !== null &&
    options.baseVersionId !== guideline.currentVersionId
  ) {
    const [current] = await tx
      .select({
        id: guidelineVersions.id,
        versionNumber: guidelineVersions.versionNumber,
        publishedByEmail: users.email,
      })
      .from(guidelineVersions)
      .leftJoin(users, eq(users.id, guidelineVersions.publishedBy))
      .where(eq(guidelineVersions.id, guideline.currentVersionId));
    throw new StaleBaseVersionError(
      `${current?.publishedByEmail ?? 'Someone'} published v${current?.versionNumber} while you were editing. Review the latest version, then publish again.`,
      current,
    );
  }

  const firstPublish = guideline.status === 'draft' || guideline.currentVersionId === null;
  const changeType: ChangeType = firstPublish
    ? 'initial'
    : (options.changeType ?? draft.changeType ?? 'material');
  if (changeType === 'initial' && !firstPublish)
    throw new HttpError(400, 'Choose minor or material');
  const changeSummary =
    (options.changeSummary ?? draft.changeSummary ?? '').trim() ||
    (firstPublish ? 'Initial version' : '');
  if (!changeSummary) throw new HttpError(400, 'Describe what changed');

  const [{ highest }] = await tx
    .select({ highest: max(guidelineVersions.versionNumber) })
    .from(guidelineVersions)
    .where(eq(guidelineVersions.guidelineId, guideline.id));
  const versionNumber = (highest ?? 0) + 1;
  const now = new Date();

  await tx
    .update(guidelineVersions)
    .set({ status: 'superseded', updatedAt: now })
    .where(
      and(
        eq(guidelineVersions.guidelineId, guideline.id),
        eq(guidelineVersions.status, 'published'),
      ),
    );

  const [published] = await tx
    .update(guidelineVersions)
    .set({
      status: 'published',
      versionNumber,
      changeSummary,
      changeType,
      publishedBy: user.id,
      publishedAt: now,
      updatedAt: now,
    })
    .where(eq(guidelineVersions.id, draft.id))
    .returning();

  // Minor changes keep existing acknowledgments valid; material ones (and the first version) require new ones.
  const requiresAck = changeType !== 'minor';
  const [updated] = await tx
    .update(guidelines)
    .set({
      ...mirrorOf(published),
      status: 'published',
      currentVersionId: published.id,
      updatedAt: now,
      ...(requiresAck
        ? { ackRequiredFromVersion: versionNumber, ackDueAt: options.ackDueAt ?? null }
        : {}),
    })
    .where(eq(guidelines.id, guideline.id))
    .returning();

  return { guideline: updated, version: published, firstPublish };
}

/** Publishes the guideline's draft. `baseVersionId` guards against overwriting someone else's publish. */
export async function publishDraft(
  params: { user: AccessScope; guidelineId: number } & PublishOptions,
) {
  const { user, guidelineId, ...options } = params;
  return db.transaction(async (tx) => {
    const guideline = await lockEditableGuideline(tx, user, guidelineId);
    const draft = await findDraft(tx, guideline.id);
    if (!draft) throw new HttpError(400, 'There is no draft to publish');
    return publishLocked(tx, user, guideline, draft, options);
  });
}

/**
 * One-step "upload a new version and publish it" (the pre-M3 API). Draft creation and publishing
 * happen in one transaction under the same lock, so parallel uploads can't steal each other's draft.
 */
export async function uploadAndPublishVersion(params: {
  user: AccessScope;
  guidelineId: number;
  file: UploadedFile;
  fields: DraftFields;
}) {
  const { user, file, fields } = params;
  const sha256 = await sha256OfStoredFile(file.filename);

  const result = await db.transaction(async (tx) => {
    const guideline = await lockEditableGuideline(tx, user, params.guidelineId);
    if (await findDraft(tx, guideline.id)) {
      throw new HttpError(
        409,
        'A draft is in progress for this guideline. Publish or discard it first.',
      );
    }
    const [draft] = await tx
      .insert(guidelineVersions)
      .values({
        guidelineId: guideline.id,
        versionNumber: null,
        status: 'draft',
        title: fields.title ?? guideline.title,
        description: fields.description !== undefined ? fields.description : guideline.description,
        filePath: file.filename,
        originalFilename: file.originalname,
        sha256,
        mimeType: file.mimetype,
        fileSize: file.size,
        uploadedBy: user.id,
        createdBy: user.id,
      })
      .returning();
    return publishLocked(tx, user, guideline, draft, {
      changeSummary: fields.changeSummary ?? 'New version uploaded',
      changeType: fields.changeType ?? 'material',
    });
  });

  await storeExtractedText(result.version);
  return result;
}

/** Copies an old version into a new draft (history is never rewritten). */
export async function restoreToDraft(params: {
  user: AccessScope;
  guidelineId: number;
  versionId: number;
  replaceDraft: boolean;
}) {
  const { user } = params;

  const { draft, replacedFile, source } = await db.transaction(async (tx) => {
    const guideline = await lockEditableGuideline(tx, user, params.guidelineId);
    const [source] = await tx
      .select()
      .from(guidelineVersions)
      .where(
        and(
          eq(guidelineVersions.id, params.versionId),
          eq(guidelineVersions.guidelineId, guideline.id),
        ),
      );
    if (!source) throw new HttpError(404, 'Version not found');
    if (source.status === 'draft')
      throw new HttpError(409, 'Only published versions can be restored');

    const existing = await findDraft(tx, guideline.id);
    if (existing && !params.replaceDraft) {
      throw new HttpError(
        409,
        'A draft is already in progress. Replace it, or publish or discard it first.',
      );
    }
    if (existing) await tx.delete(guidelineVersions).where(eq(guidelineVersions.id, existing.id));

    const [draft] = await tx
      .insert(guidelineVersions)
      .values({
        guidelineId: guideline.id,
        versionNumber: null,
        status: 'draft',
        title: source.title,
        description: source.description,
        // Same stored file: files are immutable and only deleted once nothing references them.
        filePath: source.filePath,
        originalFilename: source.originalFilename,
        sha256: source.sha256,
        mimeType: source.mimeType,
        fileSize: source.fileSize,
        changeSummary: `Restored from v${source.versionNumber}`,
        changeType: 'material',
        restoredFromVersionId: source.id,
        uploadedBy: source.uploadedBy,
        createdBy: user.id,
      })
      .returning();

    const [text] = await tx
      .select()
      .from(guidelineVersionTexts)
      .where(eq(guidelineVersionTexts.versionId, source.id));
    if (text) {
      await tx
        .insert(guidelineVersionTexts)
        .values({ versionId: draft.id, content: text.content, truncated: text.truncated });
    }

    return { draft, replacedFile: existing?.filePath ?? null, source };
  });

  if (replacedFile) await deleteUnreferencedFiles([replacedFile]);
  return { draft, source };
}

/** Acknowledges the guideline's current published version. Idempotent. */
export async function acknowledgeCurrentVersion(user: AccessScope, guideline: Guideline) {
  if (guideline.status !== 'published' || guideline.currentVersionId === null) {
    throw new HttpError(
      409,
      guideline.status === 'archived'
        ? "Archived guidelines can't be acknowledged"
        : 'This guideline has not been published yet',
    );
  }

  await db
    .insert(guidelineAcknowledgments)
    .values({
      guidelineId: guideline.id,
      guidelineVersionId: guideline.currentVersionId,
      userId: user.id,
    })
    .onConflictDoNothing();

  const [acknowledgment] = await db
    .select()
    .from(guidelineAcknowledgments)
    .where(
      and(
        eq(guidelineAcknowledgments.guidelineVersionId, guideline.currentVersionId),
        eq(guidelineAcknowledgments.userId, user.id),
      ),
    )
    .orderBy(desc(guidelineAcknowledgments.acknowledgedAt))
    .limit(1);
  return acknowledgment;
}

/**
 * Best effort: extract and store the version's text for comparisons. Never throws.
 * Returns the stored text, or null when the file has no extractable text.
 */
export async function storeExtractedText(
  version: Pick<Version, 'id' | 'filePath' | 'mimeType'>,
): Promise<{ content: string; truncated: boolean } | null> {
  try {
    const text = await extractText(version.filePath, version.mimeType);
    if (!text) return null;
    await db
      .insert(guidelineVersionTexts)
      .values({ versionId: version.id, content: text.content, truncated: text.truncated })
      .onConflictDoUpdate({
        target: guidelineVersionTexts.versionId,
        set: { content: text.content, truncated: text.truncated, createdAt: new Date() },
      });
    return text;
  } catch (err) {
    console.warn(`Could not store text for version ${version.id}:`, (err as Error).message);
    return null;
  }
}

import type { Request, Response } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../../../db/index.js';
import {
  guidelineAcknowledgments,
  guidelineVersionTexts,
  guidelineVersions,
  users,
} from '../../../../db/schema.js';
import { can } from '../../../../auth/permissions.js';
import {
  canEditGuideline,
  scopeFor,
  userCanSeeCategorySql,
  type AccessScope,
} from '../../../../auth/scope.js';
import { recordAuditLog } from '../../../../lib/auditLog.js';
import { sendStoredFile } from '../../../../lib/fileServing.js';
import { HttpError } from '../../../../lib/http.js';
import { optionalString, parseId } from '../../../../lib/validate.js';
import { loadGuidelineForUser, type GuidelineRow } from '../access.js';
import {
  MAX_CHANGE_SUMMARY_LENGTH,
  optionalId,
  parseOptionalDate,
  presentGuideline,
  readGuidelineFields,
} from '../guidelines.controller.js';
import { DiffTooLargeError, diffText, type TextDiff } from './compare.js';
import {
  StaleBaseVersionError,
  acknowledgeCurrentVersion,
  discardDraft,
  publishDraft,
  restoreToDraft,
  saveDraft,
  storeExtractedText,
  uploadAndPublishVersion,
  type DraftFields,
} from './versions.service.js';
import { notifyMaterialChange } from './notifications.js';

type Version = typeof guidelineVersions.$inferSelect;

const creators = alias(users, 'creators');
const publishers = alias(users, 'publishers');
const uploaders = alias(users, 'uploaders');
const sources = alias(guidelineVersions, 'sources');

function readChangeType(value: unknown): 'minor' | 'material' | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === 'minor' || value === 'material') return value;
  throw new HttpError(400, 'Type of change must be "minor" or "material"');
}

function readDraftFields(body: unknown): DraftFields {
  const input = (body ?? {}) as Record<string, unknown>;
  const { title, description } = readGuidelineFields(body);
  const fields: DraftFields = {};
  if (title) fields.title = title;
  if (input.description !== undefined) fields.description = description ?? null;
  const changeSummary = optionalString(input.changeSummary, 'Change summary', {
    maxLength: MAX_CHANGE_SUMMARY_LENGTH,
  });
  if (changeSummary !== undefined) fields.changeSummary = changeSummary.trim() || null;
  const changeType = readChangeType(input.changeType);
  if (changeType) fields.changeType = changeType;
  return fields;
}

/** Drafts are visible only to people who can edit the guideline. */
function canSeeVersion(
  user: AccessScope,
  guideline: GuidelineRow,
  version: Pick<Version, 'status'>,
) {
  return version.status !== 'draft' || canEditGuideline(user, guideline);
}

async function loadVersion(
  req: Request,
  guideline: GuidelineRow,
  param = 'versionId',
): Promise<Version> {
  const versionId = parseId(req.params[param]);
  const [version] = await db
    .select()
    .from(guidelineVersions)
    .where(
      and(eq(guidelineVersions.id, versionId), eq(guidelineVersions.guidelineId, guideline.id)),
    );
  if (!version || !canSeeVersion(await scopeFor(req), guideline, version))
    throw new HttpError(404, 'Not found');
  return version;
}

/** Full history: draft first (editors only), then published and superseded versions, newest first. */
export async function listVersions(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guideline = await loadGuidelineForUser(req);
  const reports = can(user, 'guidelines.viewReports');

  const rows = await db
    .select({
      id: guidelineVersions.id,
      versionNumber: guidelineVersions.versionNumber,
      status: guidelineVersions.status,
      title: guidelineVersions.title,
      description: guidelineVersions.description,
      mimeType: guidelineVersions.mimeType,
      fileSize: guidelineVersions.fileSize,
      originalFilename: guidelineVersions.originalFilename,
      changeSummary: guidelineVersions.changeSummary,
      changeType: guidelineVersions.changeType,
      createdAt: guidelineVersions.createdAt,
      updatedAt: guidelineVersions.updatedAt,
      publishedAt: guidelineVersions.publishedAt,
      createdByEmail: creators.email,
      publishedByEmail: publishers.email,
      uploadedByEmail: uploaders.email,
      restoredFromVersionNumber: sources.versionNumber,
      hasText: sql<boolean>`exists (select 1 from ${guidelineVersionTexts} t where t.${sql.identifier('version_id')} = ${guidelineVersions.id})`,
      acknowledgedCount: reports
        ? sql<number>`(select count(distinct a.${sql.identifier('user_id')})::int from ${guidelineAcknowledgments} a where a.${sql.identifier('guideline_version_id')} = ${guidelineVersions.id})`
        : sql<null>`null`,
    })
    .from(guidelineVersions)
    .innerJoin(creators, eq(creators.id, guidelineVersions.createdBy))
    .innerJoin(uploaders, eq(uploaders.id, guidelineVersions.uploadedBy))
    .leftJoin(publishers, eq(publishers.id, guidelineVersions.publishedBy))
    .leftJoin(sources, eq(sources.id, guidelineVersions.restoredFromVersionId))
    .where(eq(guidelineVersions.guidelineId, guideline.id))
    .orderBy(sql`${guidelineVersions.versionNumber} desc nulls first`, desc(guidelineVersions.id));

  res.json(rows.filter((row) => canSeeVersion(user, guideline, row)));
}

export async function previewVersion(req: Request, res: Response) {
  const guideline = await loadGuidelineForUser(req);
  const version = await loadVersion(req, guideline);
  await sendStoredFile(res, version, 'preview');
}

export async function downloadVersion(req: Request, res: Response) {
  const guideline = await loadGuidelineForUser(req);
  const version = await loadVersion(req, guideline);
  const label = version.versionNumber ? `v${version.versionNumber}` : 'draft';
  await sendStoredFile(res, { ...version, title: `${version.title} (${label})` }, 'download');
}

/** POST /:id/drafts (multipart): start the draft, or replace its file and/or details. */
export async function upsertDraft(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  const { draft, created } = await saveDraft({
    user,
    guidelineId,
    file: req.file,
    fields: readDraftFields(req.body),
  });

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: created ? 'guideline.draft_started' : 'guideline.draft_updated',
    entityType: 'guideline',
    entityId: guidelineId,
  });
  res.status(created ? 201 : 200).json(draft);
}

/** PATCH /:id/drafts: change the draft's details (title, description, change note/type). */
export async function updateDraft(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  const { draft } = await saveDraft({ user, guidelineId, fields: readDraftFields(req.body) }).catch(
    (err) => {
      if (err instanceof HttpError && err.message.startsWith('A file is required'))
        throw new HttpError(404, 'There is no draft');
      throw err;
    },
  );
  res.json(draft);
}

export async function removeDraft(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  const { deletedGuideline } = await discardDraft(user, guidelineId);

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: deletedGuideline ? 'guideline.draft_deleted' : 'guideline.draft_discarded',
    entityType: 'guideline',
    entityId: guidelineId,
    metadata: deletedGuideline ? { title: deletedGuideline.title } : undefined,
  });
  res.status(204).end();
}

/** POST /:id/publish { changeSummary, changeType, baseVersionId?, ackDueDate?, notify? } */
export async function publish(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const changeSummary = optionalString(body.changeSummary, 'Change summary', {
    maxLength: MAX_CHANGE_SUMMARY_LENGTH,
  });
  const changeType = readChangeType(body.changeType);
  const baseVersionId = optionalId(body.baseVersionId, 'Base version');
  const ackDueAt = parseOptionalDate(
    optionalString(body.ackDueDate, 'Due date', { maxLength: 64 }),
  );
  const notify = body.notify === true || body.notify === 'true';

  try {
    const { guideline, version } = await publishDraft({
      user,
      guidelineId,
      changeSummary,
      changeType,
      baseVersionId,
      ackDueAt,
    });

    await recordAuditLog({
      companyId: user.companyId,
      userId: user.id,
      action: 'guideline.published',
      entityType: 'guideline',
      entityId: guideline.id,
      metadata: {
        version: version.versionNumber,
        changeType: version.changeType,
        changeSummary: version.changeSummary,
      },
    });

    const notified =
      notify && version.changeType !== 'minor'
        ? await notifyMaterialChange({ user, guideline, version })
        : 0;
    res.json({ guideline: await presentGuideline(user, guideline.id), version, notified });
  } catch (err) {
    if (err instanceof StaleBaseVersionError) {
      return res.status(409).json({ error: err.message, currentVersion: err.current });
    }
    throw err;
  }
}

/** POST /:id/versions/:versionId/restore { replaceDraft? } */
export async function restore(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  const versionId = parseId(req.params.versionId);
  const replaceDraft = (req.body as { replaceDraft?: unknown } | undefined)?.replaceDraft === true;
  const { draft, source } = await restoreToDraft({ user, guidelineId, versionId, replaceDraft });

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'guideline.version_restored',
    entityType: 'guideline',
    entityId: guidelineId,
    metadata: { fromVersion: source.versionNumber },
  });
  res.status(201).json(draft);
}

/**
 * Legacy one-step "upload new version" (pre-M3 clients): starts a draft with the file and publishes
 * it straight away as a material change.
 */
export async function uploadAndPublish(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guidelineId = parseId(req.params.id);
  if (!req.file) throw new HttpError(400, 'A file is required');

  const { guideline, version } = await uploadAndPublishVersion({
    user,
    guidelineId,
    file: req.file,
    fields: readDraftFields(req.body),
  });

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'guideline.version_uploaded',
    entityType: 'guideline',
    entityId: guidelineId,
    metadata: { version: version.versionNumber },
  });
  res.status(201).json(await presentGuideline(user, guideline.id));
}

interface VersionSummary {
  id: number;
  versionNumber: number | null;
  status: string;
  title: string;
  publishedAt: Date | null;
}

function summarize(v: Version): VersionSummary {
  return {
    id: v.id,
    versionNumber: v.versionNumber,
    status: v.status,
    title: v.title,
    publishedAt: v.publishedAt,
  };
}

/** GET /:id/compare?from=&to= : metadata diff and, when both files have text, a line diff. */
export async function compare(req: Request, res: Response) {
  const guideline = await loadGuidelineForUser(req);
  const fromId = optionalId(req.query.from, 'from');
  const toId = optionalId(req.query.to, 'to');
  if (!fromId || !toId) throw new HttpError(400, 'Choose two versions to compare');

  const loadById = async (id: number) => {
    const [version] = await db
      .select()
      .from(guidelineVersions)
      .where(and(eq(guidelineVersions.id, id), eq(guidelineVersions.guidelineId, guideline.id)));
    if (!version || !canSeeVersion(await scopeFor(req), guideline, version))
      throw new HttpError(404, 'Version not found');
    return version;
  };
  const [from, to] = await Promise.all([loadById(fromId), loadById(toId)]);

  const file = (v: Version) => ({
    name: v.originalFilename ?? v.filePath,
    size: v.fileSize,
    mimeType: v.mimeType,
    sha256: v.sha256,
  });
  const sameFile =
    from.sha256 && to.sha256 ? from.sha256 === to.sha256 : from.filePath === to.filePath;
  const fields = [
    {
      field: 'title',
      label: 'Title',
      from: from.title,
      to: to.title,
      changed: from.title !== to.title,
    },
    {
      field: 'description',
      label: 'Description',
      from: from.description,
      to: to.description,
      changed: (from.description ?? '') !== (to.description ?? ''),
    },
    { field: 'file', label: 'File', from: file(from), to: file(to), changed: !sameFile },
    {
      field: 'changeType',
      label: 'Type of change',
      from: from.changeType,
      to: to.changeType,
      changed: from.changeType !== to.changeType,
    },
  ];

  const texts = await db
    .select()
    .from(guidelineVersionTexts)
    .where(sql`${guidelineVersionTexts.versionId} in (${from.id}, ${to.id})`);
  // Versions uploaded before text extraction existed (or whose extraction failed) are
  // extracted on first comparison, so old history becomes comparable without a backfill job.
  const textFor = async (v: Version) =>
    texts.find((t) => t.versionId === v.id) ?? (sameFile ? null : await storeExtractedText(v));
  const [fromText, toText] = await Promise.all([textFor(from), textFor(to)]);

  let text:
    | { status: 'available'; diff: TextDiff; truncated: boolean }
    | { status: 'unavailable' | 'too_large' | 'identical' };
  if (sameFile) text = { status: 'identical' };
  else if (!fromText || !toText) text = { status: 'unavailable' };
  else {
    try {
      text = {
        status: 'available',
        diff: diffText(fromText.content, toText.content),
        truncated: fromText.truncated || toText.truncated,
      };
    } catch (err) {
      if (!(err instanceof DiffTooLargeError)) throw err;
      text = { status: 'too_large' };
    }
  }

  res.json({
    from: { ...summarize(from), changeSummary: from.changeSummary },
    to: { ...summarize(to), changeSummary: to.changeSummary },
    fields,
    text,
  });
}

export async function acknowledge(req: Request, res: Response) {
  const user = await scopeFor(req);
  const guideline = await loadGuidelineForUser(req);
  const acknowledgment = await acknowledgeCurrentVersion(user, guideline);
  const [current] = guideline.currentVersionId
    ? await db
        .select({ versionNumber: guidelineVersions.versionNumber })
        .from(guidelineVersions)
        .where(eq(guidelineVersions.id, guideline.currentVersionId))
    : [];

  await recordAuditLog({
    companyId: user.companyId,
    userId: user.id,
    action: 'guideline.acknowledged',
    entityType: 'guideline',
    entityId: guideline.id,
    metadata: { version: current?.versionNumber ?? null },
  });
  res.json(acknowledgment);
}

/** Who is up to date with the latest material change, and the last version each person acknowledged. */
export async function listAcknowledgments(req: Request, res: Response) {
  const scope = await scopeFor(req);
  const guideline = await loadGuidelineForUser(req);

  const rows = await db.execute<{
    userId: number;
    email: string;
    acknowledgedAt: string | null;
    lastAcknowledgedVersion: number | null;
    lastAcknowledgedAt: string | null;
  }>(sql`
    SELECT u.id AS "userId", u.email AS "email",
      (SELECT max(a.acknowledged_at) FROM guideline_acknowledgments a
         JOIN guideline_versions v ON v.id = a.guideline_version_id
        WHERE a.guideline_id = ${guideline.id} AND a.user_id = u.id
          AND v.version_number >= ${guideline.ackRequiredFromVersion}) AS "acknowledgedAt",
      last.version_number AS "lastAcknowledgedVersion",
      last.acknowledged_at AS "lastAcknowledgedAt"
    FROM users u
    LEFT JOIN LATERAL (
      SELECT v.version_number, a.acknowledged_at FROM guideline_acknowledgments a
        JOIN guideline_versions v ON v.id = a.guideline_version_id
       WHERE a.guideline_id = ${guideline.id} AND a.user_id = u.id
       ORDER BY v.version_number DESC, a.acknowledged_at DESC LIMIT 1
    ) last ON true
    WHERE u.company_id = ${guideline.companyId} AND u.status = 'active'
      AND ${userCanSeeCategorySql({ id: sql`u.id`, role: sql`u.role` }, guideline.categoryId, scope.enforceVisibility)}
    ORDER BY u.email
  `);

  res.json(
    rows.map((row) => ({
      ...row,
      acknowledgedAt: row.acknowledgedAt ? new Date(row.acknowledgedAt).toISOString() : null,
      lastAcknowledgedAt: row.lastAcknowledgedAt
        ? new Date(row.lastAcknowledgedAt).toISOString()
        : null,
    })),
  );
}

import { Router } from 'express';
import {
  access,
  archive,
  download,
  getOne,
  list,
  listOwnerCandidates,
  preview,
  remove,
  summary,
  unarchive,
  update,
  upload as uploadGuideline,
} from './guidelines.controller.js';
import {
  acknowledge,
  compare,
  downloadVersion,
  listAcknowledgments,
  listVersions,
  previewVersion,
  publish,
  removeDraft,
  restore,
  updateDraft,
  uploadAndPublish,
  upsertDraft,
} from './versions/versions.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { cleanupUploadOnFailure, validateUploadedFile } from '../../../middleware/uploads.js';
import { asyncHandler } from '../../../lib/http.js';
import { upload } from '../../../lib/multer.js';

export const guidelinesRouter = Router();

// Order matters: register cleanup before multer writes the file, validate right after.
// Permission guards run first, so unauthorised uploads never reach the disk.
const singleFileUpload = [cleanupUploadOnFailure, upload.single('file'), validateUploadedFile];
const view = requirePermission('guidelines.view');
const edit = requirePermission('guidelines.edit');

guidelinesRouter.use(requireAuth);

// Library
guidelinesRouter.get('/', view, asyncHandler(list));
guidelinesRouter.get('/summary', view, asyncHandler(summary));
guidelinesRouter.get(
  '/owner-candidates',
  requirePermission('guidelines.editAny'),
  asyncHandler(listOwnerCandidates),
);
guidelinesRouter.post(
  '/',
  requirePermission('guidelines.create'),
  ...singleFileUpload,
  asyncHandler(uploadGuideline),
);

// One guideline
guidelinesRouter.get('/:id', view, asyncHandler(getOne));
guidelinesRouter.get('/:id/download', view, asyncHandler(download));
guidelinesRouter.get('/:id/preview', view, asyncHandler(preview));
guidelinesRouter.get(
  '/:id/access',
  requirePermission('guidelines.viewReports'),
  asyncHandler(access),
);
guidelinesRouter.patch('/:id', edit, asyncHandler(update));
guidelinesRouter.post(
  '/:id/archive',
  requirePermission('guidelines.archive'),
  asyncHandler(archive),
);
guidelinesRouter.post(
  '/:id/unarchive',
  requirePermission('guidelines.archive'),
  asyncHandler(unarchive),
);
guidelinesRouter.delete('/:id', requirePermission('guidelines.delete'), asyncHandler(remove));

// Version control (M3)
guidelinesRouter.get('/:id/versions', view, asyncHandler(listVersions));
guidelinesRouter.post('/:id/versions', edit, ...singleFileUpload, asyncHandler(uploadAndPublish));
guidelinesRouter.get('/:id/versions/:versionId/preview', view, asyncHandler(previewVersion));
guidelinesRouter.get('/:id/versions/:versionId/download', view, asyncHandler(downloadVersion));
guidelinesRouter.post('/:id/versions/:versionId/restore', edit, asyncHandler(restore));
guidelinesRouter.post('/:id/drafts', edit, ...singleFileUpload, asyncHandler(upsertDraft));
guidelinesRouter.patch('/:id/drafts', edit, asyncHandler(updateDraft));
guidelinesRouter.delete('/:id/drafts', edit, asyncHandler(removeDraft));
guidelinesRouter.post('/:id/publish', edit, asyncHandler(publish));
guidelinesRouter.get('/:id/compare', view, asyncHandler(compare));

// Acknowledgments
guidelinesRouter.post(
  '/:id/acknowledge',
  requirePermission('guidelines.acknowledge'),
  asyncHandler(acknowledge),
);
guidelinesRouter.get(
  '/:id/acknowledgments',
  requirePermission('guidelines.viewReports'),
  asyncHandler(listAcknowledgments),
);

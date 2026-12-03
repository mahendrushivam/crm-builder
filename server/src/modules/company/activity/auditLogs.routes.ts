import { Router } from 'express';
import { list } from './auditLogs.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';

export const auditLogsRouter = Router();

auditLogsRouter.use(requireAuth, requirePermission('activity.view'));
auditLogsRouter.get('/', asyncHandler(list));

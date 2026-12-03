import { Router } from 'express';
import { create, list, preview, remove, update } from './groups.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';

export const groupsRouter = Router();

const manage = requirePermission('team.manage');

groupsRouter.use(requireAuth);
groupsRouter.get('/', requirePermission('team.view'), asyncHandler(list));
groupsRouter.get('/access-preview', manage, asyncHandler(preview));
groupsRouter.post('/', manage, asyncHandler(create));
groupsRouter.patch('/:id', manage, asyncHandler(update));
groupsRouter.delete('/:id', manage, asyncHandler(remove));

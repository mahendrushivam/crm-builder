import { Router } from 'express';
import {
  create,
  deactivate,
  list,
  reactivate,
  sendReset,
  setGroups,
  update,
} from './users.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';

export const usersRouter = Router();

const manage = requirePermission('team.manage');

usersRouter.use(requireAuth);
// Editors can see the team (read-only); only Admins change it.
usersRouter.get('/', requirePermission('team.view'), asyncHandler(list));
usersRouter.post('/', manage, asyncHandler(create));
usersRouter.patch('/:id', manage, asyncHandler(update));
usersRouter.post('/:id/deactivate', manage, asyncHandler(deactivate));
usersRouter.post('/:id/reactivate', manage, asyncHandler(reactivate));
usersRouter.post('/:id/password-reset', manage, asyncHandler(sendReset));
usersRouter.put('/:id/groups', manage, asyncHandler(setGroups));

import { Router } from 'express';
import { create, list, remove, reorder, update } from './categories.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';

export const categoriesRouter = Router();

categoriesRouter.use(requireAuth);
categoriesRouter.get('/', requirePermission('guidelines.view'), asyncHandler(list));
categoriesRouter.post('/', requirePermission('categories.manage'), asyncHandler(create));
categoriesRouter.put('/order', requirePermission('categories.manage'), asyncHandler(reorder));
categoriesRouter.patch('/:id', requirePermission('categories.manage'), asyncHandler(update));
categoriesRouter.delete('/:id', requirePermission('categories.manage'), asyncHandler(remove));

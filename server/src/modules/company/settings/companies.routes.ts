import { Router } from 'express';
import { getMine, updateMine } from './companies.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';

export const companiesRouter = Router();

companiesRouter.use(requireAuth);
companiesRouter.get('/me', asyncHandler(getMine));
companiesRouter.patch('/me', requirePermission('company.manage'), asyncHandler(updateMine));

import { Router } from 'express';
import {
  accept,
  create,
  createLink,
  decline,
  list,
  lookup,
  resend,
  revoke,
} from './invitations.controller.js';
import { requireAuth } from '../../../middleware/auth.js';
import { requirePermission } from '../../../auth/permissions.js';
import { asyncHandler } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/rateLimit.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

/** The invitee's side: no session yet. Rate-limited per IP (token guessing, account spam). */
export const publicInvitationsRouter = Router();
publicInvitationsRouter.get(
  '/lookup',
  rateLimit({ windowMs: FIFTEEN_MINUTES, max: 60 }),
  asyncHandler(lookup),
);
publicInvitationsRouter.post(
  '/accept',
  rateLimit({ windowMs: FIFTEEN_MINUTES, max: 10 }),
  asyncHandler(accept),
);
publicInvitationsRouter.post(
  '/decline',
  rateLimit({ windowMs: FIFTEEN_MINUTES, max: 10 }),
  asyncHandler(decline),
);

/** The Admin's side (team.manage). */
export const invitationsRouter = Router();
invitationsRouter.use(requireAuth, requirePermission('team.manage'));
invitationsRouter.get('/', asyncHandler(list));
invitationsRouter.post(
  '/',
  rateLimit({ windowMs: ONE_HOUR, max: 30, key: (req) => `user:${req.user?.id}` }),
  asyncHandler(create),
);
invitationsRouter.post('/:id/resend', asyncHandler(resend));
invitationsRouter.post('/:id/link', asyncHandler(createLink));
invitationsRouter.delete('/:id', asyncHandler(revoke));

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './env.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { guidelinesRouter } from './modules/company/guidelines/guidelines.routes.js';
import { usersRouter } from './modules/company/team/users.routes.js';
import { companiesRouter } from './modules/company/settings/companies.routes.js';
import { auditLogsRouter } from './modules/company/activity/auditLogs.routes.js';
import { categoriesRouter } from './modules/company/categories/categories.routes.js';
import {
  invitationsRouter,
  publicInvitationsRouter,
} from './modules/company/team/invitations.routes.js';
import { webhooksRouter } from './modules/webhooks/brevo.webhook.js';
import { groupsRouter } from './modules/company/groups/groups.routes.js';
import { rolesRouter } from './modules/company/roles/roles.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { securityHeaders } from './middleware/securityHeaders.js';

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);

app.use(securityHeaders);
app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));

app.use('/api/auth', authRouter);
app.use('/api/guidelines', guidelinesRouter);
app.use('/api/users', usersRouter);
app.use('/api/companies', companiesRouter);
app.use('/api/audit-logs', auditLogsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/groups', groupsRouter);
app.use('/api/roles', rolesRouter);
// Public routes first: the invitee has no session yet.
app.use('/api/invitations', publicInvitationsRouter);
app.use('/api/invitations', invitationsRouter);
app.use('/api/webhooks', webhooksRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

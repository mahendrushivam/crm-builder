import type { Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../../db/index.js';
import { companies } from '../../../db/schema.js';
import { recordAuditLog } from '../../../lib/auditLog.js';
import { optionalString } from '../../../lib/validate.js';

export async function getMine(req: Request, res: Response) {
  const [company] = await db.select().from(companies).where(eq(companies.id, req.user!.companyId));

  if (!company) {
    return res.status(404).json({ error: 'Company not found' });
  }

  res.json(company);
}

export async function updateMine(req: Request, res: Response) {
  const name = optionalString(req.body?.name, 'Name', { maxLength: 255 })?.trim();

  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }

  const [company] = await db
    .update(companies)
    .set({ name })
    .where(eq(companies.id, req.user!.companyId))
    .returning();

  await recordAuditLog({
    companyId: req.user!.companyId,
    userId: req.user!.id,
    action: 'company.updated',
    entityType: 'company',
    entityId: company.id,
    metadata: { name: company.name },
  });

  res.json(company);
}

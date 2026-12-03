import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { emailOutbox, type EmailStatus } from '../../db/schema.js';
import { mailConfig } from '../../env.js';
import { asyncHandler } from '../../lib/http.js';
import { normalizeMessageId } from '../../lib/mail/transport.js';

/**
 * Brevo transactional webhook (docs/roadmap/README.md §3.5): delivery feedback for sent email.
 *
 * Configure in Brevo → Transactional → Settings → Webhook, URL `${API}/api/webhooks/brevo`, with the
 * shared secret either as a Bearer token (recommended) or as `?token=` in the URL. Events are matched
 * to outbox rows by message id. Handling is idempotent and never moves a status backwards, so
 * retries and out-of-order delivery are harmless.
 */

const EVENT_STATUS: Record<string, EmailStatus> = {
  request: 'sent',
  deferred: 'deferred',
  soft_bounce: 'deferred',
  delivered: 'delivered',
  hard_bounce: 'bounced',
  invalid_email: 'bounced',
  blocked: 'blocked',
  spam: 'complained',
  error: 'failed',
};

/** Later stages win; a final outcome (bounced, blocked…) is never overwritten by an earlier one. */
const RANK: Record<EmailStatus, number> = {
  queued: 0,
  sending: 1,
  sent: 2,
  deferred: 3,
  delivered: 4,
  complained: 5,
  bounced: 5,
  blocked: 5,
  failed: 5,
};

const EVENT_LABEL: Record<string, string> = {
  soft_bounce: 'Soft bounce',
  hard_bounce: 'Hard bounce',
  invalid_email: 'Invalid address',
  blocked: 'Blocked',
  spam: 'Marked as spam',
  error: 'Provider error',
  deferred: 'Deferred',
};

interface BrevoEvent {
  event?: unknown;
  'message-id'?: unknown;
  reason?: unknown;
  date?: unknown;
  ts_event?: unknown;
}

function secretMatches(req: Request, secret: string): boolean {
  const header = req.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ')
    ? header.slice(7)
    : typeof req.query.token === 'string'
      ? req.query.token
      : '';
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return provided.length > 0 && crypto.timingSafeEqual(a, b);
}

function eventTime(event: BrevoEvent): Date {
  if (typeof event.ts_event === 'number') return new Date(event.ts_event * 1000);
  if (typeof event.date === 'string' && !Number.isNaN(Date.parse(event.date)))
    return new Date(event.date);
  return new Date();
}

export async function applyBrevoEvent(event: BrevoEvent): Promise<'updated' | 'ignored'> {
  const type = typeof event.event === 'string' ? event.event : '';
  const messageId = normalizeMessageId(
    typeof event['message-id'] === 'string' ? event['message-id'] : null,
  );
  const status = EVENT_STATUS[type];
  if (!messageId || !status) return 'ignored';

  const [row] = await db
    .select()
    .from(emailOutbox)
    .where(eq(emailOutbox.providerMessageId, messageId));
  if (!row) return 'ignored';

  const at = eventTime(event);
  if (RANK[status] < RANK[row.status]) {
    await db.update(emailOutbox).set({ lastEventAt: at }).where(eq(emailOutbox.id, row.id));
    return 'ignored';
  }
  const reason =
    typeof event.reason === 'string' && event.reason ? event.reason.slice(0, 300) : null;
  const label = EVENT_LABEL[type];
  await db
    .update(emailOutbox)
    .set({
      status,
      lastEventAt: at,
      ...(status === 'delivered' ? { deliveredAt: at, lastError: null } : {}),
      ...(label ? { lastError: reason ? `${label}: ${reason}` : label } : {}),
    })
    .where(eq(emailOutbox.id, row.id));
  return 'updated';
}

async function handle(req: Request, res: Response) {
  const secret = mailConfig().brevoWebhookSecret;
  // Disabled unless a secret is configured: an open endpoint would let anyone forge delivery status.
  if (!secret) return res.status(404).json({ error: 'Not found' });
  if (!secretMatches(req, secret)) return res.status(401).json({ error: 'Invalid webhook secret' });

  const body: unknown = req.body;
  const events: BrevoEvent[] = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && 'event' in body
      ? [body as BrevoEvent]
      : [];
  if (events.length === 0 || events.length > 500)
    return res.status(400).json({ error: 'Expected a Brevo event' });

  let updated = 0;
  for (const event of events) {
    if (event && typeof event === 'object' && (await applyBrevoEvent(event)) === 'updated')
      updated += 1;
  }
  // Always 200 for authenticated requests, so Brevo doesn't retry events we chose to ignore.
  res.json({ received: events.length, updated });
}

export const webhooksRouter = Router();
webhooksRouter.post('/brevo', asyncHandler(handle));

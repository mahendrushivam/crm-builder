import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { emailOutbox, type EmailStatus } from '../../db/schema.js';
import { PermanentMailError, getMailTransport, type MailTransport } from './transport.js';
import type { RenderedEmail } from './templates.js';

/**
 * Transactional outbox (docs/roadmap/README.md §3.5).
 *
 * enqueueEmail() is called inside the same transaction as the business change (invitation,
 * password reset…), so an email is never lost and never sent for a change that rolled back.
 * processOutbox() sends due rows afterwards; the worker in index.ts calls it every few seconds.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = Tx | typeof db;

export const MAX_ATTEMPTS = 5;
/** Retry delays after attempts 1..4: 30s, 1m, 2m, 4m. */
export const BASE_RETRY_DELAY_MS = 30_000;
/** A row stuck in "sending" (e.g. the process died mid-send) is retried after this lease. */
export const SENDING_LEASE_MS = 5 * 60_000;

export type EmailKind = 'invitation' | 'password_reset' | 'guideline_change' | 'role_changed';

export interface EnqueueEmailParams {
  companyId: number | null;
  kind: EmailKind;
  to: string;
  message: RenderedEmail;
  related?: { type: string; id: number };
}

export async function enqueueEmail(executor: Executor, params: EnqueueEmailParams) {
  const { subject, html, text, replyTo, fromName, toName } = params.message;
  const [row] = await executor
    .insert(emailOutbox)
    .values({
      companyId: params.companyId,
      kind: params.kind,
      toEmail: params.to,
      subject,
      payload: {
        html,
        text,
        replyTo: replyTo ?? null,
        fromName: fromName ?? null,
        toName: toName ?? null,
      },
      relatedType: params.related?.type ?? null,
      relatedId: params.related?.id ?? null,
    })
    .returning({ id: emailOutbox.id });
  return row.id;
}

export function retryDelayMs(attempt: number): number {
  return BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attempt - 1);
}

type OutboxRow = typeof emailOutbox.$inferSelect;

/** Claims due rows so concurrent workers (or API instances) never send the same email twice. */
async function claimDue(limit: number): Promise<OutboxRow[]> {
  const rows = await db.execute<{ id: number }>(sql`
    UPDATE email_outbox SET status = 'sending', attempts = attempts + 1,
      next_attempt_at = now() + (${SENDING_LEASE_MS} * interval '1 millisecond')
    WHERE id IN (
      SELECT id FROM email_outbox
      WHERE status IN ('queued', 'sending') AND next_attempt_at <= now()
      ORDER BY id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  return db
    .select()
    .from(emailOutbox)
    .where(
      sql`${emailOutbox.id} in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    )
    .orderBy(emailOutbox.id);
}

export interface OutboxRunResult {
  sent: number;
  retrying: number;
  failed: number;
}

export async function processOutbox(
  options: { transport?: MailTransport; limit?: number } = {},
): Promise<OutboxRunResult> {
  const transport = options.transport ?? getMailTransport();
  const result: OutboxRunResult = { sent: 0, retrying: 0, failed: 0 };
  const rows = await claimDue(options.limit ?? 20);

  for (const row of rows) {
    // Only update rows we still own (still 'sending' with this attempt count).
    const owned = and(
      eq(emailOutbox.id, row.id),
      eq(emailOutbox.status, 'sending'),
      eq(emailOutbox.attempts, row.attempts),
    );
    if (!row.payload) {
      await db
        .update(emailOutbox)
        .set({ status: 'failed', lastError: 'Message body missing' })
        .where(owned);
      result.failed += 1;
      continue;
    }
    try {
      const { messageId } = await transport.send({
        to: row.toEmail,
        toName: row.payload.toName,
        subject: row.subject,
        html: row.payload.html,
        text: row.payload.text,
        replyTo: row.payload.replyTo,
        fromName: row.payload.fromName,
        tags: [row.kind],
      });
      await db
        .update(emailOutbox)
        // The body can contain live links (invite/reset tokens): don't keep it once delivered to the provider.
        .set({
          status: 'sent',
          sentAt: new Date(),
          providerMessageId: messageId,
          lastError: null,
          payload: null,
        })
        .where(owned);
      result.sent += 1;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const giveUp = err instanceof PermanentMailError || row.attempts >= MAX_ATTEMPTS;
      await db
        .update(emailOutbox)
        .set(
          giveUp
            ? { status: 'failed' as EmailStatus, lastError: message, payload: null }
            : {
                status: 'queued' as EmailStatus,
                lastError: message,
                nextAttemptAt: new Date(Date.now() + retryDelayMs(row.attempts)),
              },
        )
        .where(owned);
      if (giveUp) result.failed += 1;
      else result.retrying += 1;
    }
  }
  return result;
}

let timer: NodeJS.Timeout | null = null;
let running: Promise<unknown> | null = null;

function runOnce() {
  if (running) return running;
  running = processOutbox()
    .catch((err) => console.error('Email outbox run failed:', err))
    .finally(() => {
      running = null;
    });
  return running;
}

/** Starts the in-process worker (index.ts only; tests call processOutbox directly). */
export function startOutboxWorker(intervalMs = 5000): () => Promise<void> {
  if (!timer) {
    timer = setInterval(runOnce, intervalMs);
    timer.unref();
  }
  return async () => {
    if (timer) clearInterval(timer);
    timer = null;
    await running;
  };
}

/** Sends queued email now instead of waiting for the next tick (no-op when the worker isn't running). */
export function nudgeOutbox() {
  if (timer) setImmediate(runOnce);
}

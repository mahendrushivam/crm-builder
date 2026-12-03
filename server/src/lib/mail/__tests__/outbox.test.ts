import { describe, expect, it } from 'vitest';
import { db } from '../../../db/index.js';
import { emailOutbox } from '../../../db/schema.js';
import { createCompanyWithUser } from '../../../test/helpers.js';
import { MAX_ATTEMPTS, enqueueEmail, processOutbox, retryDelayMs } from '../outbox.js';
import { MemoryTransport, PermanentMailError } from '../transport.js';

const message = { subject: 'Hello', html: '<p>Hi</p>', text: 'Hi' };

async function queue(count = 1) {
  const { company } = await createCompanyWithUser('Acme', 'a@acme.test');
  for (let i = 0; i < count; i++) {
    await enqueueEmail(db, {
      companyId: company.id,
      kind: 'invitation',
      to: `p${i}@acme.test`,
      message,
    });
  }
}

const rows = () => db.select().from(emailOutbox).orderBy(emailOutbox.id);
const makeDue = () => db.update(emailOutbox).set({ nextAttemptAt: new Date(Date.now() - 1000) });

describe('email outbox', () => {
  it('sends queued email and forgets the body afterwards', async () => {
    await queue(2);
    const transport = new MemoryTransport();
    expect(await processOutbox({ transport })).toEqual({ sent: 2, retrying: 0, failed: 0 });
    expect(transport.sent.map((m) => m.to)).toEqual(['p0@acme.test', 'p1@acme.test']);
    expect(transport.sent[0].tags).toEqual(['invitation']);
    expect((await rows()).map((r) => [r.status, r.attempts, r.payload])).toEqual([
      ['sent', 1, null],
      ['sent', 1, null],
    ]);
    expect(await processOutbox({ transport })).toEqual({ sent: 0, retrying: 0, failed: 0 });
  });

  it('retries with exponential backoff and gives up after 5 attempts', async () => {
    await queue();
    const transport = new MemoryTransport();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      transport.failNext(new Error('503 Service Unavailable'));
      const before = Date.now();
      const result = await processOutbox({ transport });
      const [row] = await rows();
      expect(row.attempts).toBe(attempt);
      if (attempt < MAX_ATTEMPTS) {
        expect(result.retrying).toBe(1);
        expect(row.status).toBe('queued');
        expect(row.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
          before + retryDelayMs(attempt) - 50,
        );
        // Not due yet: nothing happens until the backoff passes.
        expect(await processOutbox({ transport })).toEqual({ sent: 0, retrying: 0, failed: 0 });
        await makeDue();
      } else {
        expect(result.failed).toBe(1);
        expect(row).toMatchObject({
          status: 'failed',
          lastError: '503 Service Unavailable',
          payload: null,
        });
      }
    }
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(4)).toBe(240_000);
  });

  it('does not retry messages the provider rejected outright', async () => {
    await queue();
    const transport = new MemoryTransport();
    transport.failNext(new PermanentMailError('Brevo returned 400: invalid email'));
    expect(await processOutbox({ transport })).toEqual({ sent: 0, retrying: 0, failed: 1 });
    expect((await rows())[0]).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('never sends the same email twice when workers run concurrently', async () => {
    await queue(10);
    const transport = new MemoryTransport();
    await Promise.all([
      processOutbox({ transport, limit: 4 }),
      processOutbox({ transport, limit: 4 }),
      processOutbox({ transport, limit: 4 }),
    ]);
    await processOutbox({ transport });
    expect(transport.sent).toHaveLength(10);
    expect(new Set(transport.sent.map((m) => m.to)).size).toBe(10);
  });

  it('picks up rows left in "sending" by a crashed worker once their lease expires', async () => {
    await queue();
    await db
      .update(emailOutbox)
      .set({ status: 'sending', attempts: 1, nextAttemptAt: new Date(Date.now() - 1000) });
    const transport = new MemoryTransport();
    expect((await processOutbox({ transport })).sent).toBe(1);
    expect((await rows())[0].attempts).toBe(2);
  });
});

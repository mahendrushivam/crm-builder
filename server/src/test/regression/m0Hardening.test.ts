/**
 * Regression tests for the defects reproduced in docs/roadmap/README.md §2.2 (milestone M0).
 * Each describe block names the defect it guards against.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../../app.js';
import { db } from '../../db/index.js';
import { users } from '../../db/schema.js';
import { env } from '../../env.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  insertGuidelineRow,
  loginAgent,
  TEST_PASSWORD,
} from '../../test/helpers.js';

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
const HTML_PAYLOAD = Buffer.from(
  '<html><body><script>alert(document.cookie)</script></body></html>',
);

async function filesInUploadDir(): Promise<Set<string>> {
  return new Set((await fs.readdir(env.uploadDir)).filter((name) => !name.startsWith('.')));
}

async function uploadTextGuideline(agent: ReturnType<typeof request.agent>, title = 'Handbook') {
  const res = await agent
    .post('/api/guidelines')
    .field('title', title)
    .attach('file', Buffer.from('v1'), 'v1.txt');
  expect(res.status).toBe(201);
  return res.body as { id: number; filePath: string };
}

describe('D1: malformed input cannot crash the API', () => {
  it('rejects a non-string reset token without authentication (previously killed the process)', async () => {
    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: {}, password: 'password123' });
    expect(res.status).toBe(400);

    // The server is still alive and answering.
    const alive = await request(app).get('/api/auth/me');
    expect(alive.status).toBe(401);
  });

  it('rejects non-string login fields', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ['a@b.c'], password: { $ne: '' } });
    expect(res.status).toBe(400);
  });

  it.each(['abc', '1.5', '-1', '0', '99999999999', '1e3'])(
    'returns 404 for guideline id "%s"',
    async (id) => {
      await createCompanyWithUser('Company A', 'a@acme.test');
      const agent = await loginAgent('a@acme.test');

      for (const path of [
        `/api/guidelines/${id}/download`,
        `/api/guidelines/${id}/preview`,
        `/api/guidelines/${id}/versions`,
      ]) {
        const res = await agent.get(path);
        expect(res.status).toBe(404);
      }
      expect((await agent.delete(`/api/guidelines/${id}`)).status).toBe(404);
      expect((await agent.post(`/api/guidelines/${id}/acknowledge`)).status).toBe(404);
    },
  );

  it('returns 404 for a malformed user id', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    expect((await agent.delete('/api/users/abc')).status).toBe(404);
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "a@b.c", ');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Malformed JSON body');
  });

  it('rejects over-long fields with 400 instead of a database error', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const res = await agent
      .post('/api/guidelines')
      .field('title', 'x'.repeat(300))
      .attach('file', Buffer.from('content'), 'a.txt');
    expect(res.status).toBe(400);
  });
});

describe('D2: uploads cannot become stored XSS', () => {
  it('rejects HTML uploads and leaves no file behind', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const before = await filesInUploadDir();

    const res = await agent
      .post('/api/guidelines')
      .field('title', 'Evil')
      .attach('file', HTML_PAYLOAD, { filename: 'evil.html', contentType: 'text/html' });

    expect(res.status).toBe(415);
    expect(res.body.error).toMatch(/Unsupported file type/);
    expect(await filesInUploadDir()).toEqual(before);
  });

  it('rejects a file whose content does not match its extension', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');

    const res = await agent
      .post('/api/guidelines')
      .field('title', 'Fake PDF')
      .attach('file', HTML_PAYLOAD, { filename: 'policy.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(415);
  });

  it('stores the server-detected type and ignores the client-supplied MIME type', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');

    const res = await agent
      .post('/api/guidelines')
      .field('title', 'Policy')
      .attach('file', PDF_BYTES, { filename: 'policy.pdf', contentType: 'text/html' });

    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/pdf');

    const preview = await agent.get(`/api/guidelines/${res.body.id}/preview`);
    expect(preview.headers['content-type']).toBe('application/pdf');
    expect(preview.headers['content-disposition']).toMatch(/^inline/);
  });

  it('serves HTML disguised as .txt as inert, sandboxed plain text', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');

    const res = await agent
      .post('/api/guidelines')
      .field('title', 'Notes')
      .attach('file', HTML_PAYLOAD, { filename: 'notes.txt', contentType: 'text/html' });
    expect(res.status).toBe(201);

    const preview = await agent.get(`/api/guidelines/${res.body.id}/preview`);
    expect(preview.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(preview.headers['x-content-type-options']).toBe('nosniff');
    expect(preview.headers['content-security-policy']).toMatch(/sandbox/);
  });

  it('never renders a legacy HTML file (stored before the allowlist) inline as HTML', async () => {
    const { company, user } = await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');

    // Simulate a file accepted by the old code: spoofed text/html MIME, binary-ish content.
    const filePath = `${crypto.randomUUID()}-legacy.html`;
    await fs.writeFile(
      `${env.uploadDir}/${filePath}`,
      Buffer.concat([HTML_PAYLOAD, Buffer.from([0, 0, 0])]),
    );
    const row = await insertGuidelineRow(company.id, user.id, {
      title: 'Legacy',
      filePath,
      mimeType: 'text/html',
      fileSize: 10,
    });

    const preview = await agent.get(`/api/guidelines/${row.id}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.headers['content-type']).toBe('application/octet-stream');
    expect(preview.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('downloads keep the file extension in the filename', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const row = await uploadTextGuideline(agent, 'Employee Handbook');

    const res = await agent.get(`/api/guidelines/${row.id}/download`);
    expect(res.headers['content-disposition']).toContain('filename="Employee Handbook.txt"');
  });
});

describe('D3: sessions are revalidated on every request', () => {
  it('a removed user loses access immediately, even with a valid cookie', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    const removed = await createUserInCompany(company.id, 'carol@acme.test');
    const admin = await loginAgent('admin@acme.test');
    const carol = await loginAgent('carol@acme.test');
    expect((await carol.get('/api/guidelines')).status).toBe(200);

    // M4: people are deactivated rather than deleted.
    expect((await admin.post(`/api/users/${removed.id}/deactivate`)).status).toBe(200);

    const res = await carol.get('/api/guidelines');
    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']?.[0]).toMatch(/token=;/);
  });

  it('a deleted user row also ends the session', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    const removed = await createUserInCompany(company.id, 'carol@acme.test');
    const carol = await loginAgent('carol@acme.test');
    await db.delete(users).where(eq(users.id, removed.id));
    expect((await carol.get('/api/guidelines')).status).toBe(401);
  });

  it('a role change applies on the next request, not the next login', async () => {
    const { user } = await createCompanyWithUser('Company A', 'admin@acme.test');
    const agent = await loginAgent('admin@acme.test');
    expect((await agent.get('/api/users')).status).toBe(200);

    await db.update(users).set({ role: 'viewer' }).where(eq(users.id, user.id));

    expect((await agent.get('/api/users')).status).toBe(403);
  });
});

describe('D4: concurrent version uploads keep a consistent history', () => {
  it('serialises parallel uploads: contiguous version numbers, no lost updates', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const row = await uploadTextGuideline(agent);

    const PARALLEL = 8;
    const results = await Promise.all(
      Array.from({ length: PARALLEL }, (_, i) =>
        agent
          .post(`/api/guidelines/${row.id}/versions`)
          .attach('file', Buffer.from(`v${i + 2}`), `v${i + 2}.txt`),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(PARALLEL).fill(201));

    const history = await agent.get(`/api/guidelines/${row.id}/versions`);
    const numbers = (history.body as Array<{ versionNumber: number }>)
      .map((v) => v.versionNumber)
      .sort((a, b) => a - b);
    // Since M3 the history lists every version including the current one: v1 … v(PARALLEL+1).
    expect(numbers).toEqual(Array.from({ length: PARALLEL + 1 }, (_, i) => i + 1));

    const current = await agent.get(`/api/guidelines/${row.id}`);
    expect(current.body.version).toBe(PARALLEL + 1);
  });
});

describe('D5: deleting a guideline removes every stored file', () => {
  it('removes the current file and all archived version files', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const before = await filesInUploadDir();

    const row = await uploadTextGuideline(agent);
    await agent
      .post(`/api/guidelines/${row.id}/versions`)
      .attach('file', Buffer.from('v2'), 'v2.txt');
    await agent
      .post(`/api/guidelines/${row.id}/versions`)
      .attach('file', Buffer.from('v3'), 'v3.txt');
    expect((await filesInUploadDir()).size).toBe(before.size + 3);

    expect((await agent.delete(`/api/guidelines/${row.id}`)).status).toBe(204);
    expect(await filesInUploadDir()).toEqual(before);
  });

  it('does not keep the file of a rejected upload', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    const before = await filesInUploadDir();

    const res = await agent
      .post('/api/guidelines')
      .attach('file', Buffer.from('no title'), 'a.txt');
    expect(res.status).toBe(400);
    expect(await filesInUploadDir()).toEqual(before);
  });

  it('does not keep the file when a version upload is forbidden', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'member@acme.test', 'editor', { editorGroup: false });
    const admin = await loginAgent('admin@acme.test');
    const member = await loginAgent('member@acme.test');
    const row = await uploadTextGuideline(admin);
    const before = await filesInUploadDir();

    const res = await member
      .post(`/api/guidelines/${row.id}/versions`)
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(res.status).toBe(403);
    expect(await filesInUploadDir()).toEqual(before);
  });
});

describe('D7: emails are case-insensitive', () => {
  it('stores emails lower-cased and logs in regardless of case', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ companyName: 'Acme', email: '  Alice@Example.COM ', password: TEST_PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe('alice@example.com');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ALICE@example.com', password: TEST_PASSWORD });
    expect(login.status).toBe(200);
  });

  it('rejects creating an account that differs only by case', async () => {
    const { company } = await createCompanyWithUser('Company A', 'admin@acme.test');
    await createUserInCompany(company.id, 'bob@acme.test');
    const admin = await loginAgent('admin@acme.test');

    const res = await admin
      .post('/api/invitations')
      .send({ emails: ['Bob@Acme.test'], role: 'editor' });
    expect(res.body.results).toEqual([
      expect.objectContaining({ email: 'bob@acme.test', status: 'already_member' }),
    ]);

    const signup = await request(app)
      .post('/api/auth/register')
      .send({ companyName: 'Other', email: 'BOB@ACME.TEST', password: TEST_PASSWORD });
    expect(signup.status).toBe(409);
  });

  it('the database itself refuses case-variant duplicates', async () => {
    const { company } = await createCompanyWithUser('Company A', 'a@acme.test');
    await expect(createUserInCompany(company.id, 'A@ACME.TEST')).rejects.toThrow();
  });
});

describe('D9: search treats wildcards literally', () => {
  it('matches % and _ as characters, not wildcards', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');
    const agent = await loginAgent('a@acme.test');
    await uploadTextGuideline(agent, '100% remote policy');
    await uploadTextGuideline(agent, 'Travel policy');

    const percent = await agent.get('/api/guidelines').query({ search: '%' });
    expect(percent.body.items.map((g: { title: string }) => g.title)).toEqual([
      '100% remote policy',
    ]);

    const underscore = await agent.get('/api/guidelines').query({ search: '_' });
    expect(underscore.body.total).toBe(0);
  });
});

describe('Rate limiting on authentication endpoints', () => {
  it('throttles repeated login attempts for the same email', async () => {
    await createCompanyWithUser('Company A', 'a@acme.test');

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'a@acme.test', password: 'wrong-password' });
      expect(res.status).toBe(401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@acme.test', password: TEST_PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();

    // A different account from the same IP is not locked out.
    await createCompanyWithUser('Company B', 'b@acme.test');
    const other = await request(app)
      .post('/api/auth/login')
      .send({ email: 'b@acme.test', password: TEST_PASSWORD });
    expect(other.status).toBe(200);
  });
});

describe('Security headers', () => {
  it('sets baseline headers and hides the framework', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});

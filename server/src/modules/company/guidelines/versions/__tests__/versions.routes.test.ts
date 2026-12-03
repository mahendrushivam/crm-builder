/** M3: drafts, publishing, minor vs material, restore, compare, per-version acknowledgments. */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../../../../db/index.js';
import { guidelineAcknowledgments, guidelineVersionTexts } from '../../../../../db/schema.js';
import {
  createCompanyWithUser,
  createUserInCompany,
  loginAgent,
} from '../../../../../test/helpers.js';
import { buildPdf } from '../../../../../test/pdf.js';

type Agent = Awaited<ReturnType<typeof loginAgent>>;

async function setup() {
  const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
  // owner: an Editor in the default category's editor group. reader: an Editor outside it, who can
  // read and see reports but not edit (D-10).
  await createUserInCompany(company.id, 'owner@acme.test');
  await createUserInCompany(company.id, 'reader@acme.test', 'editor', { editorGroup: false });
  return {
    admin: await loginAgent('admin@acme.test'),
    owner: await loginAgent('owner@acme.test'),
    reader: await loginAgent('reader@acme.test'),
  };
}

async function create(agent: Agent, content = 'v1 content', extra: Record<string, string> = {}) {
  const req = agent.post('/api/guidelines').field('title', 'Handbook');
  for (const [k, v] of Object.entries(extra)) req.field(k, v);
  const res = await req.attach('file', Buffer.from(content), 'handbook.txt');
  expect(res.status).toBe(201);
  return res.body as { id: number };
}

async function startDraft(
  agent: Agent,
  id: number,
  content: string,
  fields: Record<string, string> = {},
) {
  const req = agent.post(`/api/guidelines/${id}/drafts`);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req.attach('file', Buffer.from(content), 'handbook.txt');
}

async function publish(agent: Agent, id: number, body: Record<string, unknown>) {
  return agent.post(`/api/guidelines/${id}/publish`).send(body);
}

async function versions(agent: Agent, id: number) {
  const res = await agent.get(`/api/guidelines/${id}/versions`);
  expect(res.status).toBe(200);
  return res.body as Array<{
    id: number;
    versionNumber: number | null;
    status: string;
    changeType: string;
    changeSummary: string;
  }>;
}

describe('drafts', () => {
  it('are private to people who can edit the guideline', async () => {
    const { admin, owner, reader } = await setup();
    const g = await create(owner);
    expect((await startDraft(owner, g.id, 'v2 draft')).status).toBe(201);

    expect((await versions(owner, g.id)).map((v) => v.status)).toEqual(['draft', 'published']);
    expect((await versions(admin, g.id)).map((v) => v.status)).toEqual(['draft', 'published']);
    expect((await versions(reader, g.id)).map((v) => v.status)).toEqual(['published']);

    expect((await owner.get(`/api/guidelines/${g.id}`)).body.hasDraft).toBe(true);
    expect((await reader.get(`/api/guidelines/${g.id}`)).body.hasDraft).toBe(false);

    const draftId = (await versions(owner, g.id))[0].id;
    expect((await reader.get(`/api/guidelines/${g.id}/versions/${draftId}/download`)).status).toBe(
      404,
    );
    expect((await owner.get(`/api/guidelines/${g.id}/versions/${draftId}/download`)).text).toBe(
      'v2 draft',
    );

    // Members see the published content until the draft is published.
    expect((await reader.get(`/api/guidelines/${g.id}/download`)).text).toBe('v1 content');
  });

  it('only one draft exists: saving again replaces it', async () => {
    const { owner } = await setup();
    const g = await create(owner);
    expect((await startDraft(owner, g.id, 'first try')).status).toBe(201);
    expect(
      (await startDraft(owner, g.id, 'second try', { changeSummary: 'Clarified' })).status,
    ).toBe(200);

    const all = await versions(owner, g.id);
    expect(all.filter((v) => v.status === 'draft')).toHaveLength(1);
    expect(all[0].changeSummary).toBe('Clarified');
    expect((await owner.get(`/api/guidelines/${g.id}/versions/${all[0].id}/download`)).text).toBe(
      'second try',
    );
  });

  it('can be discarded', async () => {
    const { owner } = await setup();
    const g = await create(owner);
    await startDraft(owner, g.id, 'nope');
    expect((await owner.delete(`/api/guidelines/${g.id}/drafts`)).status).toBe(204);
    expect((await versions(owner, g.id)).map((v) => v.status)).toEqual(['published']);
    expect((await owner.delete(`/api/guidelines/${g.id}/drafts`)).status).toBe(404);
  });

  it('cannot be started by people who cannot edit the guideline, or on archived guidelines', async () => {
    const { admin, owner, reader } = await setup();
    const g = await create(owner);
    expect((await startDraft(reader, g.id, 'x')).status).toBe(403);

    await admin.post(`/api/guidelines/${g.id}/archive`);
    expect((await startDraft(admin, g.id, 'x')).status).toBe(409);
  });
});

describe('new guidelines saved as drafts', () => {
  it('stay hidden until their first publish', async () => {
    const { owner, reader } = await setup();
    const g = await create(owner, 'draft body', { publish: 'false' });

    expect((await reader.get(`/api/guidelines/${g.id}`)).status).toBe(404);
    expect((await reader.get('/api/guidelines')).body.total).toBe(0);
    expect((await reader.get('/api/guidelines/summary')).body.total).toBe(0);

    const mine = await owner.get('/api/guidelines').query({ status: 'drafts' });
    expect(mine.body.items.map((x: { id: number; status: string }) => [x.id, x.status])).toEqual([
      [g.id, 'draft'],
    ]);
    expect((await owner.get('/api/guidelines/summary')).body.drafts).toBe(1);
    expect((await owner.post(`/api/guidelines/${g.id}/acknowledge`)).status).toBe(409);

    const published = await publish(owner, g.id, {});
    expect(published.status).toBe(200);
    expect(published.body.version).toMatchObject({
      versionNumber: 1,
      changeType: 'initial',
      changeSummary: 'Initial version',
    });
    expect((await reader.get(`/api/guidelines/${g.id}`)).body).toMatchObject({
      status: 'published',
      version: 1,
    });
  });

  it('discarding the only draft deletes the never-published guideline', async () => {
    const { owner } = await setup();
    const g = await create(owner, 'draft', { publish: 'false' });
    expect((await owner.delete(`/api/guidelines/${g.id}/drafts`)).status).toBe(204);
    expect((await owner.get(`/api/guidelines/${g.id}`)).status).toBe(404);
  });
});

describe('publishing', () => {
  it('assigns the next number, supersedes the previous version and records the change', async () => {
    const { owner, reader } = await setup();
    const g = await create(owner);
    await startDraft(owner, g.id, 'v2 content');

    expect((await publish(owner, g.id, { changeType: 'material' })).status).toBe(400); // change note required
    const res = await publish(owner, g.id, {
      changeSummary: 'Retention now 24 months',
      changeType: 'material',
    });
    expect(res.status).toBe(200);

    expect(
      (await versions(reader, g.id)).map((v) => [v.versionNumber, v.status, v.changeType]),
    ).toEqual([
      [2, 'published', 'material'],
      [1, 'superseded', 'initial'],
    ]);
    const detail = (await reader.get(`/api/guidelines/${g.id}`)).body;
    expect(detail).toMatchObject({
      version: 2,
      changeSummary: 'Retention now 24 months',
      changeType: 'material',
    });
    expect((await reader.get(`/api/guidelines/${g.id}/download`)).text).toBe('v2 content');
  });

  it('refuses to publish over a version someone else published meanwhile (409)', async () => {
    const { admin, owner } = await setup();
    const g = await create(owner);
    const base = (await versions(owner, g.id))[0].id;

    await admin
      .post(`/api/guidelines/${g.id}/versions`)
      .attach('file', Buffer.from('admin v2'), 'v2.txt');
    await startDraft(owner, g.id, 'owner edit');

    const res = await publish(owner, g.id, {
      changeSummary: 'Mine',
      changeType: 'minor',
      baseVersionId: base,
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/admin@acme\.test published v2 while you were editing/);
    expect(res.body.currentVersion).toMatchObject({ versionNumber: 2 });
  });

  it('20 parallel publishes produce contiguous version numbers with no lost updates', async () => {
    const { owner } = await setup();
    const g = await create(owner);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        owner
          .post(`/api/guidelines/${g.id}/versions`)
          .attach('file', Buffer.from(`content ${i}`), `v${i}.txt`),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(201));

    const all = await versions(owner, g.id);
    expect(all.map((v) => v.versionNumber)).toEqual(Array.from({ length: 21 }, (_, i) => 21 - i));
    expect(all.filter((v) => v.status === 'published')).toHaveLength(1);

    // Every upload survived as its own version (no lost updates).
    const contents = await Promise.all(
      all.map((v) =>
        owner.get(`/api/guidelines/${g.id}/versions/${v.id}/download`).then((r) => r.text),
      ),
    );
    expect(new Set(contents).size).toBe(21);
  });
});

describe('acknowledgments per version', () => {
  it('minor changes keep people up to date; material changes ask again; history is kept', async () => {
    const { owner, reader } = await setup();
    const g = await create(owner);
    await reader.post(`/api/guidelines/${g.id}/acknowledge`);

    await startDraft(owner, g.id, 'typo fixed');
    await publish(owner, g.id, { changeSummary: 'Typo', changeType: 'minor' });
    let detail = (await reader.get(`/api/guidelines/${g.id}`)).body;
    expect(detail.version).toBe(2);
    expect(detail.acknowledgedAt).not.toBeNull();
    expect((await reader.get('/api/guidelines').query({ needsMyAck: 'true' })).body.total).toBe(0);

    await startDraft(owner, g.id, 'new rules');
    await publish(owner, g.id, {
      changeSummary: 'New rules',
      changeType: 'material',
      ackDueDate: '2030-01-31',
    });
    detail = (await reader.get(`/api/guidelines/${g.id}`)).body;
    expect(detail).toMatchObject({ version: 3, acknowledgedAt: null, ackRequiredFromVersion: 3 });
    expect(detail.lastAcknowledgment).toMatchObject({ versionNumber: 1 });
    expect(new Date(detail.ackDueAt).toISOString().slice(0, 10)).toBe('2030-01-31');
    expect((await reader.get('/api/guidelines').query({ needsMyAck: 'true' })).body.total).toBe(1);

    // The v1 acknowledgment is still on record.
    const rows = await db
      .select()
      .from(guidelineAcknowledgments)
      .where(eq(guidelineAcknowledgments.guidelineId, g.id));
    expect(rows).toHaveLength(1);

    await reader.post(`/api/guidelines/${g.id}/acknowledge`);
    expect((await reader.get(`/api/guidelines/${g.id}`)).body.lastAcknowledgment).toMatchObject({
      versionNumber: 3,
    });
    expect(
      await db
        .select()
        .from(guidelineAcknowledgments)
        .where(eq(guidelineAcknowledgments.guidelineId, g.id)),
    ).toHaveLength(2);
  });

  it('the report shows who is up to date and the last version each person acknowledged', async () => {
    const { admin, owner, reader } = await setup();
    const g = await create(owner);
    await reader.post(`/api/guidelines/${g.id}/acknowledge`);
    await owner
      .post(`/api/guidelines/${g.id}/versions`)
      .attach('file', Buffer.from('v2'), 'v2.txt');
    await owner.post(`/api/guidelines/${g.id}/acknowledge`);

    const report = (await admin.get(`/api/guidelines/${g.id}/acknowledgments`)).body as Array<{
      email: string;
      acknowledgedAt: string | null;
      lastAcknowledgedVersion: number | null;
    }>;
    const byEmail = Object.fromEntries(report.map((r) => [r.email, r]));
    expect(byEmail['owner@acme.test']).toMatchObject({ lastAcknowledgedVersion: 2 });
    expect(byEmail['owner@acme.test'].acknowledgedAt).not.toBeNull();
    expect(byEmail['reader@acme.test']).toMatchObject({
      acknowledgedAt: null,
      lastAcknowledgedVersion: 1,
    });
    expect(byEmail['admin@acme.test']).toMatchObject({
      acknowledgedAt: null,
      lastAcknowledgedVersion: null,
    });

    const versionList = await admin.get(`/api/guidelines/${g.id}/versions`);
    expect(
      versionList.body.map((v: { versionNumber: number; acknowledgedCount: number }) => [
        v.versionNumber,
        v.acknowledgedCount,
      ]),
    ).toEqual([
      [2, 1],
      [1, 1],
    ]);
  });
});

describe('restore', () => {
  it('copies an old version into a new draft, keeping history', async () => {
    const { owner } = await setup();
    const g = await create(owner, 'original wording');
    await owner
      .post(`/api/guidelines/${g.id}/versions`)
      .attach('file', Buffer.from('bad change'), 'v2.txt');
    const v1 = (await versions(owner, g.id)).find((v) => v.versionNumber === 1)!;

    const restored = await owner.post(`/api/guidelines/${g.id}/versions/${v1.id}/restore`);
    expect(restored.status).toBe(201);
    expect(restored.body).toMatchObject({
      status: 'draft',
      changeSummary: 'Restored from v1',
      restoredFromVersionId: v1.id,
    });

    expect((await owner.post(`/api/guidelines/${g.id}/versions/${v1.id}/restore`)).status).toBe(
      409,
    );
    expect(
      (
        await owner
          .post(`/api/guidelines/${g.id}/versions/${v1.id}/restore`)
          .send({ replaceDraft: true })
      ).status,
    ).toBe(201);

    await publish(owner, g.id, { changeSummary: 'Back to the original', changeType: 'material' });
    expect((await owner.get(`/api/guidelines/${g.id}/download`)).text).toBe('original wording');
    expect((await versions(owner, g.id)).map((v) => v.versionNumber)).toEqual([3, 2, 1]);
  });
});

describe('compare', () => {
  it('diffs the extracted text of two versions', async () => {
    const { owner, reader } = await setup();
    const g = await create(
      owner,
      'Purpose\nData is kept for 36 months.\nContact: legal@acme.test\n',
    );
    await owner
      .post(`/api/guidelines/${g.id}/versions`)
      .field('changeSummary', 'Shorter retention')
      .attach(
        'file',
        Buffer.from('Purpose\nData is kept for 24 months.\nContact: legal@acme.test\n'),
        'v2.txt',
      );
    const [v2, v1] = await versions(reader, g.id);

    const res = await reader
      .get(`/api/guidelines/${g.id}/compare`)
      .query({ from: v1.id, to: v2.id });
    expect(res.status).toBe(200);
    expect(res.body.to).toMatchObject({ versionNumber: 2, changeSummary: 'Shorter retention' });
    expect(res.body.fields.find((f: { field: string }) => f.field === 'file').changed).toBe(true);
    expect(res.body.text.status).toBe('available');
    expect(res.body.text.diff).toMatchObject({ added: 1, removed: 1 });
    const changed = res.body.text.diff.blocks
      .flatMap(
        (b: {
          lines?: Array<{ type: string; segments?: Array<{ text: string; changed: boolean }> }>;
        }) => b.lines ?? [],
      )
      .filter((l: { type: string }) => l.type === 'add')[0];
    expect(
      changed.segments
        .filter((s: { changed: boolean }) => s.changed)
        .map((s: { text: string }) => s.text),
    ).toEqual(['24']);
  });

  it('extracts text on first comparison for versions stored before extraction existed', async () => {
    const { owner } = await setup();
    const g = await create(owner, 'Rule one\nRule two\n');
    await owner
      .post(`/api/guidelines/${g.id}/versions`)
      .field('changeSummary', 'Rule two changed')
      .attach('file', Buffer.from('Rule one\nRule 2\n'), 'v2.txt');
    const [v2, v1] = await versions(owner, g.id);
    await db.delete(guidelineVersionTexts);

    const res = await owner
      .get(`/api/guidelines/${g.id}/compare`)
      .query({ from: v1.id, to: v2.id });
    expect(res.body.text.status).toBe('available');
    expect(res.body.text.diff).toMatchObject({ added: 1, removed: 1 });
    expect(await db.select().from(guidelineVersionTexts)).toHaveLength(2);
  });

  it('works for PDFs', async () => {
    const { owner } = await setup();
    const first = await owner
      .post('/api/guidelines')
      .field('title', 'Policy')
      .attach('file', buildPdf(['Data Protection Policy', 'Retention: 36 months']), 'policy.pdf');
    const id = first.body.id;
    await owner
      .post(`/api/guidelines/${id}/versions`)
      .attach('file', buildPdf(['Data Protection Policy', 'Retention: 24 months']), 'policy.pdf');
    const [v2, v1] = await versions(owner, id);

    const res = await owner.get(`/api/guidelines/${id}/compare`).query({ from: v1.id, to: v2.id });
    expect(res.body.text.status).toBe('available');
    const lines = res.body.text.diff.blocks.flatMap(
      (b: { lines?: Array<{ type: string; text: string }> }) => b.lines ?? [],
    );
    expect(
      lines.filter((l: { type: string }) => l.type === 'del').map((l: { text: string }) => l.text),
    ).toContain('Retention: 36 months');
    expect(
      lines.filter((l: { type: string }) => l.type === 'add').map((l: { text: string }) => l.text),
    ).toContain('Retention: 24 months');
  });

  it('reports identical files (e.g. a restore) and hides drafts from readers', async () => {
    const { owner, reader } = await setup();
    const g = await create(owner);
    const [v1] = await versions(owner, g.id);
    await owner.post(`/api/guidelines/${g.id}/versions/${v1.id}/restore`);
    const [draft] = await versions(owner, g.id);

    const same = await owner
      .get(`/api/guidelines/${g.id}/compare`)
      .query({ from: v1.id, to: draft.id });
    expect(same.body.text.status).toBe('identical');
    expect(
      (await reader.get(`/api/guidelines/${g.id}/compare`).query({ from: v1.id, to: draft.id }))
        .status,
    ).toBe(404);
    expect((await reader.get(`/api/guidelines/${g.id}/compare`)).status).toBe(400);
  });
});

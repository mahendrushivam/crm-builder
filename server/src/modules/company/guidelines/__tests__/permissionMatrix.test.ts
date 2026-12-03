/**
 * M5 permission matrix (docs/roadmap/README.md, M5): every person type × every kind of guideline ×
 * every guideline endpoint → expected outcome.
 *
 * The expectations come from two literal tables below (who can SEE what, who can EDIT what), written
 * out by hand from the plan, not computed by the code under test. A second test walks the Express
 * router so no guideline endpoint can be added without a row here.
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { db } from '../../../../db/index.js';
import { guidelineVersions, users } from '../../../../db/schema.js';
import { guidelinesRouter } from '../guidelines.routes.js';
import {
  createCategory,
  createCompanyWithUser,
  createGroup,
  createUserInCompany,
  loginAgent,
} from '../../../../test/helpers.js';

type Agent = ReturnType<typeof request.agent>;
type Person =
  'admin' | 'editorIn' | 'editorOut' | 'viewerIn' | 'viewerOut' | 'outsider' | 'deactivated';
type Kind = 'open' | 'restricted' | 'draft' | 'archived';

const PEOPLE: Person[] = [
  'admin',
  'editorIn',
  'editorOut',
  'viewerIn',
  'viewerOut',
  'outsider',
  'deactivated',
];
const KINDS: Kind[] = ['open', 'restricted', 'draft', 'archived'];

/**
 * Who can SEE each kind of guideline.
 *  open:       published, category visible to everyone, edited by the "Policy editors" group
 *  restricted: published, category visible only to the "Leadership" group, edited by "Policy editors"
 *  draft:      never published, in the open category
 *  archived:   archived, in the open category
 * editorIn is in "Policy editors"; viewerIn is in "Leadership"; editorOut / viewerOut are in no group.
 */
const SEES: Record<Person, Record<Kind, boolean>> = {
  admin: { open: true, restricted: true, draft: true, archived: true },
  editorIn: { open: true, restricted: true, draft: true, archived: false },
  editorOut: { open: true, restricted: false, draft: false, archived: false },
  viewerIn: { open: true, restricted: true, draft: false, archived: false },
  viewerOut: { open: true, restricted: false, draft: false, archived: false },
  outsider: { open: false, restricted: false, draft: false, archived: false },
  deactivated: { open: false, restricted: false, draft: false, archived: false },
};

/** Who can EDIT (details, drafts, publish, restore) — only meaningful where they can see it. */
const EDITS: Record<Person, boolean> = {
  admin: true,
  editorIn: true,
  editorOut: false,
  viewerIn: false,
  viewerOut: false,
  outsider: false,
  deactivated: false,
};

/** Role-level permissions (checked before the guideline is looked at, so they're 403 for any id). */
const ROLE: Record<Person, 'admin' | 'editor' | 'viewer'> = {
  admin: 'admin',
  editorIn: 'editor',
  editorOut: 'editor',
  viewerIn: 'viewer',
  viewerOut: 'viewer',
  outsider: 'admin',
  deactivated: 'viewer',
};

type Gate = 'view' | 'edit' | 'reports' | 'adminOnly';
type Expect = 'allow' | 403 | 404 | 401;

function expected(person: Person, kind: Kind, gate: Gate): Expect {
  if (person === 'deactivated') return 401;
  const role = ROLE[person];
  if (gate === 'edit' && role === 'viewer') return 403;
  if (gate === 'reports' && role === 'viewer') return 403;
  if (gate === 'adminOnly' && role !== 'admin') return 403;
  if (!SEES[person][kind]) return 404;
  if (gate === 'edit' && !EDITS[person]) return 403;
  return 'allow';
}

interface Fixture {
  agents: Record<Person, Agent>;
  admin: Agent;
  openCategoryId: number;
  restrictedCategoryId: number;
  make: (kind: Kind) => Promise<{ id: number; versionId: number }>;
}

async function fixture(): Promise<Fixture> {
  const { company } = await createCompanyWithUser('Acme', 'admin@acme.test');
  const editorIn = await createUserInCompany(company.id, 'editor.in@acme.test', 'editor', {
    editorGroup: false,
  });
  await createUserInCompany(company.id, 'editor.out@acme.test', 'editor', { editorGroup: false });
  const viewerIn = await createUserInCompany(company.id, 'viewer.in@acme.test', 'viewer');
  await createUserInCompany(company.id, 'viewer.out@acme.test', 'viewer');
  const gone = await createUserInCompany(company.id, 'gone@acme.test', 'viewer');
  await createCompanyWithUser('Globex', 'outsider@globex.test');

  const editors = await createGroup(company.id, 'Policy editors', [editorIn.id]);
  const leadership = await createGroup(company.id, 'Leadership', [viewerIn.id, gone.id]);
  const open = await createCategory(company.id, 'Open policies', { editorGroupIds: [editors.id] });
  const restricted = await createCategory(company.id, 'Leadership only', {
    visibility: 'restricted',
    accessGroupIds: [leadership.id],
    editorGroupIds: [editors.id],
  });

  const agents = {} as Record<Person, Agent>;
  const logins: Record<Person, string> = {
    admin: 'admin@acme.test',
    editorIn: 'editor.in@acme.test',
    editorOut: 'editor.out@acme.test',
    viewerIn: 'viewer.in@acme.test',
    viewerOut: 'viewer.out@acme.test',
    outsider: 'outsider@globex.test',
    deactivated: 'gone@acme.test',
  };
  for (const person of PEOPLE) agents[person] = await loginAgent(logins[person]);
  // Signed in, then deactivated: every request must now be refused.
  await db
    .update(users)
    .set({ status: 'deactivated', sessionVersion: 1 })
    .where(eq(users.id, gone.id));

  const admin = agents.admin;
  let n = 0;
  async function make(kind: Kind) {
    n += 1;
    const categoryId = kind === 'restricted' ? restricted.id : open.id;
    const created = await admin
      .post('/api/guidelines')
      .field('title', `${kind} guideline ${n}`)
      .field('categoryId', String(categoryId))
      .field('publish', kind === 'draft' ? 'false' : 'true')
      .attach('file', Buffer.from(`${kind} v1`), 'v1.txt');
    expect(created.status).toBe(201);
    const id = created.body.id as number;
    if (kind === 'open' || kind === 'restricted') {
      // A pending draft, so draft/publish endpoints act on real data.
      expect(
        (
          await admin
            .post(`/api/guidelines/${id}/drafts`)
            .attach('file', Buffer.from(`${kind} v2`), 'v2.txt')
        ).status,
      ).toBe(201);
    }
    if (kind === 'archived')
      expect((await admin.post(`/api/guidelines/${id}/archive`)).status).toBe(200);
    const [version] = await db
      .select({ id: guidelineVersions.id })
      .from(guidelineVersions)
      .where(eq(guidelineVersions.guidelineId, id))
      .orderBy(guidelineVersions.id)
      .limit(1);
    return { id, versionId: version.id };
  }

  return { agents, admin, openCategoryId: open.id, restrictedCategoryId: restricted.id, make };
}

interface Endpoint {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  gate: Gate;
  /** Changes data: gets a fresh guideline for every call. */
  mutates?: boolean;
  call: (agent: Agent, g: { id: number; versionId: number }) => request.Test;
}

/** Every endpoint on a single guideline. */
const ENDPOINTS: Endpoint[] = [
  { method: 'GET', path: '/:id', gate: 'view', call: (a, g) => a.get(`/api/guidelines/${g.id}`) },
  {
    method: 'GET',
    path: '/:id/download',
    gate: 'view',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/download`),
  },
  {
    method: 'GET',
    path: '/:id/preview',
    gate: 'view',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/preview`),
  },
  {
    method: 'GET',
    path: '/:id/versions',
    gate: 'view',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/versions`),
  },
  {
    method: 'GET',
    path: '/:id/versions/:versionId/preview',
    gate: 'view',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/versions/${g.versionId}/preview`),
  },
  {
    method: 'GET',
    path: '/:id/versions/:versionId/download',
    gate: 'view',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/versions/${g.versionId}/download`),
  },
  {
    method: 'GET',
    path: '/:id/compare',
    gate: 'view',
    call: (a, g) =>
      a.get(`/api/guidelines/${g.id}/compare`).query({ from: g.versionId, to: g.versionId }),
  },
  {
    method: 'POST',
    path: '/:id/acknowledge',
    gate: 'view',
    mutates: true,
    call: (a, g) => a.post(`/api/guidelines/${g.id}/acknowledge`),
  },
  {
    method: 'GET',
    path: '/:id/acknowledgments',
    gate: 'reports',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/acknowledgments`),
  },
  {
    method: 'GET',
    path: '/:id/access',
    gate: 'reports',
    call: (a, g) => a.get(`/api/guidelines/${g.id}/access`),
  },
  {
    method: 'PATCH',
    path: '/:id',
    gate: 'edit',
    mutates: true,
    call: (a, g) => a.patch(`/api/guidelines/${g.id}`).send({ title: 'Renamed' }),
  },
  {
    method: 'POST',
    path: '/:id/versions',
    gate: 'edit',
    mutates: true,
    call: (a, g) =>
      a.post(`/api/guidelines/${g.id}/versions`).attach('file', Buffer.from('new'), 'new.txt'),
  },
  {
    method: 'POST',
    path: '/:id/drafts',
    gate: 'edit',
    mutates: true,
    call: (a, g) =>
      a.post(`/api/guidelines/${g.id}/drafts`).attach('file', Buffer.from('draft'), 'd.txt'),
  },
  {
    method: 'PATCH',
    path: '/:id/drafts',
    gate: 'edit',
    mutates: true,
    call: (a, g) => a.patch(`/api/guidelines/${g.id}/drafts`).send({ changeSummary: 'Clarified' }),
  },
  {
    method: 'DELETE',
    path: '/:id/drafts',
    gate: 'edit',
    mutates: true,
    call: (a, g) => a.delete(`/api/guidelines/${g.id}/drafts`),
  },
  {
    method: 'POST',
    path: '/:id/publish',
    gate: 'edit',
    mutates: true,
    call: (a, g) =>
      a
        .post(`/api/guidelines/${g.id}/publish`)
        .send({ changeSummary: 'Update', changeType: 'material' }),
  },
  {
    method: 'POST',
    path: '/:id/versions/:versionId/restore',
    gate: 'edit',
    mutates: true,
    call: (a, g) =>
      a
        .post(`/api/guidelines/${g.id}/versions/${g.versionId}/restore`)
        .send({ replaceDraft: true }),
  },
  {
    method: 'POST',
    path: '/:id/archive',
    gate: 'adminOnly',
    mutates: true,
    call: (a, g) => a.post(`/api/guidelines/${g.id}/archive`),
  },
  {
    method: 'POST',
    path: '/:id/unarchive',
    gate: 'adminOnly',
    mutates: true,
    call: (a, g) => a.post(`/api/guidelines/${g.id}/unarchive`),
  },
  {
    method: 'DELETE',
    path: '/:id',
    gate: 'adminOnly',
    mutates: true,
    call: (a, g) => a.delete(`/api/guidelines/${g.id}`),
  },
];

/** Collection endpoints, tested separately below (they filter rather than refuse). */
const COLLECTION_ROUTES = ['GET /', 'GET /summary', 'GET /owner-candidates', 'POST /'];

function matches(status: number, want: Expect): boolean {
  // "allow" means the request got past authentication and authorization; the business outcome
  // (e.g. 409 "already archived", 400 "nothing to publish") isn't what this suite is about.
  return want === 'allow' ? ![401, 403, 404].includes(status) : status === want;
}

describe('permission matrix (M5)', () => {
  it('covers every guideline endpoint (walks the Express router)', () => {
    const routes = (
      guidelinesRouter.stack as Array<{
        route?: { path: string; methods: Record<string, boolean> };
      }>
    )
      .filter((layer) => layer.route)
      .flatMap((layer) =>
        Object.keys(layer.route!.methods).map((m) => `${m.toUpperCase()} ${layer.route!.path}`),
      );
    const covered = [...ENDPOINTS.map((e) => `${e.method} ${e.path}`), ...COLLECTION_ROUTES];
    expect(routes.filter((r) => !covered.includes(r))).toEqual([]);
    expect(covered.filter((r) => !routes.includes(r))).toEqual([]);
  });

  it.each(PEOPLE)(
    '%s: every endpoint × every kind of guideline',
    async (person) => {
      const f = await fixture();
      const shared = Object.fromEntries(
        await Promise.all(KINDS.map(async (kind) => [kind, await f.make(kind)] as const)),
      ) as Record<Kind, { id: number; versionId: number }>;

      const mismatches: string[] = [];
      for (const endpoint of ENDPOINTS) {
        for (const kind of KINDS) {
          const target = endpoint.mutates ? await f.make(kind) : shared[kind];
          const res = await endpoint.call(f.agents[person], target);
          const want = expected(person, kind, endpoint.gate);
          if (!matches(res.status, want)) {
            mismatches.push(
              `${endpoint.method} ${endpoint.path} on ${kind}: expected ${want}, got ${res.status} ${JSON.stringify(res.body).slice(0, 120)}`,
            );
          }
        }
      }
      expect(mismatches).toEqual([]);
    },
    120_000,
  );
});

describe('collections never leak what you cannot see (M5)', () => {
  const RESTRICTED_TITLE = 'Board compensation';

  async function setup() {
    const f = await fixture();
    const board = await f.admin
      .post('/api/guidelines')
      .field('title', RESTRICTED_TITLE)
      .field('description', 'Leadership only')
      .field('categoryId', String(f.restrictedCategoryId))
      .attach('file', Buffer.from('secret'), 's.txt');
    expect(board.status).toBe(201);
    await f.admin
      .post('/api/guidelines')
      .field('title', 'Travel policy')
      .field('categoryId', String(f.openCategoryId))
      .attach('file', Buffer.from('open'), 'o.txt');
    return { ...f, boardId: board.body.id as number };
  }

  const titles = (res: request.Response) =>
    (res.body.items as Array<{ title: string }>).map((g) => g.title);

  it('lists, search, counts, categories and Home leave restricted guidelines out entirely', async () => {
    const f = await setup();
    for (const person of ['viewerOut', 'editorOut'] as const) {
      const agent = f.agents[person];
      const responses = await Promise.all([
        agent.get('/api/guidelines'),
        agent.get('/api/guidelines').query({ search: 'Board' }),
        agent.get('/api/guidelines').query({ needsMyAck: 'true' }),
        agent.get('/api/guidelines').query({ categoryId: f.restrictedCategoryId }),
        agent.get('/api/guidelines/summary'),
        agent.get('/api/categories'),
      ]);
      const body = JSON.stringify(responses.map((r) => r.body));
      expect(body, person).not.toContain(RESTRICTED_TITLE);
      expect(body, person).not.toContain('Leadership only');
      expect(titles(responses[0])).toEqual(['Travel policy']);
      expect(responses[4].body.total).toBe(1);
      expect((await agent.get(`/api/guidelines/${f.boardId}`)).status).toBe(404);
    }

    for (const person of ['viewerIn', 'editorIn', 'admin'] as const) {
      const res = await f.agents[person].get('/api/guidelines').query({ search: 'Board' });
      expect(titles(res), person).toEqual([RESTRICTED_TITLE]);
      const categories = await f.agents[person].get('/api/categories');
      expect(categories.body.map((c: { name: string }) => c.name)).toContain('Leadership only');
    }
  });

  it('acknowledgment denominators count only active people who can see the guideline', async () => {
    const f = await setup();
    // Acme: admin, editor.in, editor.out, viewer.in, viewer.out, and gone (deactivated).
    const board = await f.admin.get(`/api/guidelines/${f.boardId}`);
    expect(board.body.memberCount).toBe(3); // admin, editor.in (editor group), viewer.in (Leadership)
    const report = await f.admin.get(`/api/guidelines/${f.boardId}/acknowledgments`);
    expect(report.body.map((r: { email: string }) => r.email)).toEqual([
      'admin@acme.test',
      'editor.in@acme.test',
      'viewer.in@acme.test',
    ]);
    const list = await f.admin.get('/api/guidelines');
    const byTitle = Object.fromEntries(
      list.body.items.map((g: { title: string; audienceCount: number }) => [
        g.title,
        g.audienceCount,
      ]),
    );
    expect(byTitle).toEqual({ [RESTRICTED_TITLE]: 3, 'Travel policy': 5 });
  });

  it('material-change emails go only to people who can see the guideline', async () => {
    const f = await setup();
    await f.admin
      .post(`/api/guidelines/${f.boardId}/drafts`)
      .attach('file', Buffer.from('v2'), 'v2.txt');
    const res = await f.admin
      .post(`/api/guidelines/${f.boardId}/publish`)
      .send({ changeSummary: 'New bands', changeType: 'material', notify: true });
    expect(res.body.notified).toBe(2); // editor.in and viewer.in (the publisher is not emailed)
  });

  it('only offers categories people can add to, and owners who can edit there', async () => {
    const f = await setup();
    const categories = await f.agents.editorIn.get('/api/categories');
    const canEdit = Object.fromEntries(
      categories.body.map((c: { name: string; canEdit: boolean }) => [c.name, c.canEdit]),
    );
    expect(canEdit).toEqual({ 'Open policies': true, 'Leadership only': true });
    const theirs = await f.agents.editorOut.get('/api/categories');
    expect(theirs.body.map((c: { name: string; canEdit: boolean }) => [c.name, c.canEdit])).toEqual(
      [['Open policies', false]],
    );

    const editorOut = f.agents.editorOut;
    const denied = await editorOut
      .post('/api/guidelines')
      .field('title', 'X')
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(denied.status).toBe(403);
    // An invisible category answers like a missing one.
    const hidden = await editorOut
      .post('/api/guidelines')
      .field('title', 'X')
      .field('categoryId', String(f.restrictedCategoryId))
      .attach('file', Buffer.from('x'), 'x.txt');
    expect(hidden.status).toBe(400);
    expect(hidden.body.error).toBe('Category not found');

    const candidates = await f.admin
      .get('/api/guidelines/owner-candidates')
      .query({ categoryId: f.restrictedCategoryId });
    expect(candidates.body.map((c: { email: string }) => c.email)).toEqual([
      'admin@acme.test',
      'editor.in@acme.test',
    ]);
  });
});

# CRM Builder: improvement plan and design mocks

**Scope requested**

1. Improve the UX of the application
2. Make Guidelines a module of the Company workspace
3. Add version control for guidelines
4. User management: the person who registers a company can invite team members, who then see company guidelines only as far as their permissions allow

> **Revision 7.** **M5 and M6 are implemented**, so every milestone in this plan is done: groups and category access with a 560-case permission matrix, the contract migration, rollout switches, a migration rehearsal tool, an index review, a storage interface, Playwright end-to-end tests with Mailpit in CI, and API docs. See the M5 and M6 status sections and [`runbooks/m5-m6-release.md`](runbooks/m5-m6-release.md). What's left needs your environment: running the rehearsal on a copy of production before release.
>
> **Revision 6.** **M2, M3 and M4 are implemented and verified**: the whole company workflow (categories and archive → drafts, publishing, minor/material changes, compare and per-version acknowledgments → Admin/Editor/Viewer roles, email invitations with Brevo delivery tracking, deactivation). See the M2, M3 and M4 status sections, the release runbook [`runbooks/m2-m4-release.md`](runbooks/m2-m4-release.md) and screenshots in [`m2-m4-screenshots/`](m2-m4-screenshots/). M5 (groups and category access) is next.
>
> **Revision 5.** **M1 (UX foundation) is implemented and verified** (see M1 status).
>
> **Revision 4.** Editors edit only guidelines in categories whose **editor groups** they belong to (D-10, was C3). Permissions land per milestone as planned (D-7). `drizzle-orm` is added at the workspace root, which fixes `db:generate` (D-8). Node is pinned to **24.12.0** (D-9). **M1 is implemented.**
>
> **Revision 3.** Roles are now **Admin / Editor / Viewer**. There's no separate Owner role: whoever registers the company is an Admin (D-4). Only Admins/Editors upload (D-5), and only Admins archive or delete (D-6). **M0 is implemented** (see the M0 section for status and deviations).
>
> **Revision 2.** Updated with your four answers (see §7 decision log): one company per email, Editors can add and amend guidelines, no approval workflow, Brevo for email. Sections changed: §1, §3.2, §3.4, new §3.5 (Brevo), M2, M4, M5, §5, §7, §8, mocks 04/08/09, and new mocks 13–14.

**What's in this folder**

| Path | Contents |
| --- | --- |
| `README.md` | This plan |
| `mocks/*.png` | 14 design mocks (1440×900, rendered) |
| `mocks/mocks.html` | Source for the mocks. Open it in a browser; one shared app shell, realistic data |
| `current-state/*.png` | Screenshots of the app before M1, for before/after comparison |
| `m1-screenshots/`, `m2-m4-screenshots/`, `m5-m6-screenshots/` | Screenshots of the built app after each milestone |
| `runbooks/` | Release runbooks: `m0-release.md`, `m2-m4-release.md`, `m5-m6-release.md` |

---

## 1. Summary

The codebase already has guidelines, a basic form of versioning, acknowledgments, and admin-created users (`admin`/`member`). So this is mostly **restructure and extend**, not build from scratch. While reviewing it I reproduced **several defects that have to be fixed before anything is built on top**. One of them lets **anyone, without logging in**, crash the API with a single request.

Proposed sequence (estimates assume **2 full-stack engineers** plus part-time design support):

| # | Milestone | Delivers | Est. |
| --- | --- | --- | --- |
| **M0** ✅ | Foundations & hardening | Fixes the verified crash, XSS, stale-session and data-integrity bugs. Adds CI. **Done** (see M0 status) | 1 wk |
| **M1** ✅ | UX foundation | New app shell, theme, responsive layout, guideline detail page, home dashboard, readable activity log. **Done** (see M1 status) | 2–2.5 wks |
| **M2** ✅ | Guidelines module in Company workspace | Categories, status (draft/published/archived), owner, `/company/*` IA, permission helper. **Done** (see M2 status) | 1.5 wks |
| **M3** ✅ | Guideline version control | Immutable versions, drafts, publish, change notes, minor vs. material changes, restore, compare, per-version acknowledgments. **Done** (see M3 status) | 2.5 wks |
| **M4** ✅ | Team: invitations & roles | Email invites sent via **Brevo** (with delivery tracking), Admin/Editor/Viewer, deactivate (not delete), role changes. **Done** (see M4 status) | 3 wks |
| **M5** ✅ | Permission-scoped guideline access | Groups, category visibility **and category editor groups**, enforced on every guideline endpoint, permission-matrix test suite | 2–2.5 wks |
| **M6** ✅ | Hardening & rollout | E2E tests, migration rehearsal on prod snapshot, feature-flag rollout, docs | 1 wk |

M3 and M4 can run **in parallel** (one engineer each) because M2 adds the shared permission helper. That gives about **13.5 engineer-weeks** of work, a critical path of about 8 weeks, and roughly **9–10 calendar weeks** with buffer. Run strictly in sequence, it's about 13 weeks.

---

## 2. Where we're starting from

### 2.1 What already exists

| Area | Today | Gap against the requirement |
| --- | --- | --- |
| Guidelines | Flat list at `/`. Upload, edit, delete, preview, download, search, review date | No structure (categories/status/owner). No detail page. Not part of a Company area |
| Versioning | "New version" archives the previous file into `guideline_versions` and wipes **all** acknowledgments | No drafts, no change notes, no restore/compare. Not concurrency-safe. Metadata edits untracked. Ack history destroyed |
| Users | Admin creates a user **and types their password**. Roles `admin`/`member`. Delete only | No invitations, no email, no role change, no deactivate. Members can upload anything. No visibility restrictions |
| Company | Rename only | No workspace concept in the UI (company name isn't shown anywhere) |
| Tests | 71 server + 73 client tests, all passing ✅ | No E2E, no CI config in repo |

### 2.2 Verified defects (reproduced against a running server)

I reproduced each of these locally (real Postgres, seeded data, `curl`). These are findings, not guesses.

| # | Severity | Finding | Repro | Fixed in |
| --- | --- | --- | --- | --- |
| D1 | 🔴 Critical | **Anyone can crash the API, no login needed.** Express 4 + `async` handlers with no error forwarding. Any thrown error becomes an unhandled rejection and Node exits | Unauthenticated: `POST /api/auth/reset-password {"token":{}}` → process exits (`ERR_INVALID_ARG_TYPE`). Authenticated: `GET /api/guidelines/abc/download` → exits (`invalid input syntax for type integer: "NaN"`) | M0 |
| D2 | 🔴 High | **Stored XSS via preview.** Any member can upload an `.html` file. `/preview` serves it `inline` as `text/html` on the app's origin, so an admin who clicks Preview runs the script with their session | Upload `evil.html` as member → preview returns `Content-Type: text/html`, `Content-Disposition: inline` | M0 |
| D3 | 🔴 High | **Removed users keep access for up to 7 days.** `requireAuth` trusts the JWT and never checks the user still exists (role changes also won't apply until re-login) | Delete user → their old cookie still gets `200` on `/api/guidelines` | M0 (M4 extends) |
| D4 | 🟠 High | **Version numbers corrupt under concurrency.** Read-modify-write with no transaction/lock/unique index | 5 parallel uploads → `v2` archived **4 times**, current ends at `v3` (4 uploads lost) | M0 (stop-gap), M3 |
| D5 | 🟠 Medium | **Archived files orphaned on delete.** Deleting a guideline unlinks only the current file; version rows cascade but their files stay on disk forever | Delete a guideline with 5 versions → 5 files left in `uploads/` | M0 |
| D6 | 🟠 Medium | **Authors lose edit rights** after someone else uploads a version (`uploadedBy` is overwritten and doubles as the permission check) | Member uploads → admin uploads v2 → member `PATCH` → `403` | M2 |
| D7 | 🟠 Medium | **Emails are case-sensitive.** `Bob@Acme.test` creates a second account next to `bob@acme.test`; logging in with different casing fails. Invitations depend on this being right | `POST /users {email:"Bob@Acme.test"}` → `201` | M0 (+ data backfill) |
| D8 | 🟡 Low | Error handler returns `err.message` to the client. Once D1 is fixed naively, this would **leak SQL** (Drizzle errors include the query) | See `errorHandler.ts` | M0 |
| D9 | 🟡 Low | Search doesn't escape `%`/`_`: searching `%` matches everything | `?search=%25` → all rows | M0 |
| D10 | 🟡 Low | Users who uploaded a guideline can't be removed (`409`), but the UI still shows "Remove" and then says only "Failed to remove user" | Users page | M4 (deactivate) |

Also: `npm install` from the committed lockfile failed in my environment (`ws-8.23.1`, `scroll-into-view-if-needed-3.2.1` returned 404 from the registry I could reach). That may be my mirror, but it's worth confirming that `npm ci` works on a clean machine as part of M0's CI work.

### 2.3 Current UX problems (see `current-state/`)

- **The Guidelines table carries up to 7 buttons per row** (Download, Preview, History, Status, New version, Edit, Delete). Each row is about 220px tall, so only two or three guidelines fit on screen.
- The upload form is **always visible inline** above the list, for every user.
- 9 columns, including low-value ones (file size in bytes, full timestamps).
- **Not responsive**: at 390px the header email wraps one character per line and the table is cut off.
- No guideline detail page. Everything is in modals, so nothing can be linked or shared.
- Activity log shows raw codes (`guideline.version_uploaded`, `guideline #4`).
- Generic errors ("Failed to add user") hide useful server messages like "email already exists".
- Company name isn't shown anywhere. There's an 8px white frame around the app (Tailwind preflight is disabled but body margin isn't reset).
- Nothing tells a member what they personally need to do (pending acknowledgments).

---

## 3. Target design

### 3.1 Information architecture

```
Acme Inc ▾                 ← workspace block (company name + logo; one company per user, so no switcher)
  Home                     ← personal: "needs your acknowledgment", recent updates
  COMPANY
    Guidelines             ← library → /company/guidelines/:id (Overview · Versions · Acknowledgments · Access · Activity)
    Team                   ← members, pending invitations, groups          [Admin+]
    Roles & access         ← role matrix + category visibility             [Admin+]
    Activity               ← humanized audit log                           [Admin+]
    Settings               ← company profile                               [Admin+]
  (footer) avatar → My profile · Log out
```

Old routes (`/guidelines`, `/users`, `/company`, `/activity`) redirect to the new ones. *(Implemented in M1.)*

> **Interpretation of "guidelines as part of company module"**: guidelines already exist as a top-level page. I've read the requirement as making them a structured module *inside* the Company workspace, both in the UI (nav and URLs) and in the server code (`server/src/modules/company/{guidelines,team,settings,audit}`). The API stays tenant-from-session (`/api/guidelines`) rather than `/api/companies/:id/guidelines`. Nesting by company only pays off if one user can belong to several companies, and **Q1 decided they can't**: each email belongs to exactly one company.

### 3.2 Permission model: *roles decide what you can do; category access decides what you can see*

**Roles** (fixed system roles for now; the code is shaped so custom roles can be added later without rewrites):

| Permission | Admin | Editor | Viewer |
| --- | :-: | :-: | :-: |
| View guidelines (within category access) | ✓ | ✓ | ✓ |
| Acknowledge | ✓ | ✓ | ✓ |
| **Upload / create guidelines** | ✓ | ✓ in their categories¹ | – |
| **Edit / amend guidelines** (details, drafts, new versions) | ✓ | ✓ in their categories¹ | – |
| Publish versions (**directly, with no approval step**) | ✓ | ✓ in their categories¹ | – |
| Restore an old version | ✓ | ✓ in their categories¹ | – |
| **Archive / delete guidelines** | ✓ | – | – |
| View acknowledgment reports | ✓ | ✓ | – |
| Manage categories & access | ✓ | – | – |
| View team | ✓ | ✓ | – |
| Invite members | ✓ | – | – |
| Change roles/groups, deactivate | ✓ | – | – |
| Company settings, activity log | ✓ | – | – |

¹ *"Their categories"* = categories where the Editor belongs to one of the category's **editor groups** (D-10). Before groups exist (M4), it means guidelines the Editor owns.

- **No separate Owner role (D-4).** Whoever registers the company becomes an **Admin**. The registration is recorded in the audit log (`company.registered`); that's informational and grants nothing extra. All Admins are equal.
- **Last-admin guard:** a company must always have at least one *active* Admin. The last Admin can't be demoted, deactivated or removed (the existing "only admin" check is extended to role changes and deactivation).
- **Uploading is restricted to Admins and Editors (D-5).** Viewers can read and acknowledge only; upload endpoints return `403` for them.
- **Archive and delete are Admin-only (D-6).**
- **Editors edit by membership (D-10).** Each category has one or more **editor groups** ("Edited by"). An Editor can upload, amend, publish and restore guidelines only in categories where they belong to an editor group, and being in that group also lets them *see* the category. Admins edit everything. Membership, not authorship, is what grants editing, which also removes D6.
- The guideline's *owner* field is the person accountable for a document ("who to ask"), not a role. It must be an Admin or an Editor who can edit that category.
- **Only Admins and Editors can add or change guidelines. There is no approval workflow** (decision Q2): a publish by an Admin or Editor goes live immediately. Drafts still exist as a private working copy, not as a review gate. Every publish is audit-logged with the publisher, change note and change type, so there's still a full record of who changed what.
- **Category visibility**: `everyone` or `restricted` to one or more **groups** (e.g. Engineering, Leadership). Admins always see everything.
- **Invisible means absent**: a guideline the user can't see doesn't appear in lists, counts, search, or acknowledgment stats, and direct URLs return **404** (not 403, which would confirm it exists).
- Viewers only ever see the **current published version**: no drafts, no unpublished guidelines.
- **Enforcement is server-side**. The UI hides controls for a better experience, but the API is the source of truth.

Implementation shape:

```ts
// server/src/auth/permissions.ts
export const PERMISSIONS = ['guidelines.view', 'guidelines.create', 'guidelines.publish', ...] as const;
const ROLE_PERMISSIONS: Record<Role, Permission[]> = { admin: [...], editor: [...], viewer: [...] };
export const can = (user: SessionUser, p: Permission) => ROLE_PERMISSIONS[user.role].includes(p);
export const requirePermission = (p: Permission) => (req, res, next) => ...;

// server/src/modules/company/guidelines/scope.ts — THE single place visibility is decided
export function visibleGuidelinesWhere(user: SessionUser): SQL { ... }
export async function loadGuidelineForUser(id: number, user: SessionUser) { ... } // 404 if not visible
```

Today each of the 11 guideline handlers repeats its own `companyId` check. Routing them all through `loadGuidelineForUser` is what makes the M5 guarantee testable.

`GET /api/auth/me` returns `permissions: string[]`. The client uses `usePermission('guidelines.publish')` and `<Can permission="…">`.

### 3.3 Version-control rules

1. **Published versions are immutable.** Nothing is overwritten. Files get content-hashed (sha256) storage keys.
2. **Lifecycle:** `draft → published → superseded`. At most one draft per guideline. Members only ever see the current published version.
3. **Version numbers are assigned at publish time**, so a discarded draft never leaves a gap (v1, v2, v3…).
4. **Every publish needs a change note** ("What changed?") and a **change type**:
   - *Minor* (wording, formatting, contacts): existing acknowledgments carry over.
   - *Material* (the rules changed): everyone with access must re-acknowledge, with an optional due date.
5. **Acknowledgments are tied to a version** and never deleted. A user is "up to date" if they acknowledged any version at or after the latest *material* version. This keeps the full audit trail ("Priya acknowledged v3 on 12 Sep"), which today is wiped on every upload.
6. **Restore** copies an old version into a new *draft*. History is never rewritten.
7. **Concurrency:** publish runs in one transaction with `SELECT … FOR UPDATE` on the guideline row and a unique index on `(guideline_id, version_number)`. The client sends `baseVersionId`. If someone else published first, the response is `409` with the message "Sam published v5 while you were editing".
8. **Guideline-level metadata** (category, owner, review date, visibility) isn't versioned. Edits to it are audit-logged with before/after values. Title/description are snapshotted into each version so compare can show them.
9. **Compare:** metadata diff for every file type, plus side-by-side preview. A text diff is available where text can be extracted (PDF, DOCX, MD, TXT), done at upload time.

### 3.4 Invitation flow

```
Admin: Invite (emails[], role, groups[], message)
   └─► invitations row (token stored as sha256 hash, expires 7d) ─► email with /invite/<token>
Invitee: GET /api/invitations/lookup?token=…  → company, inviter, role, email (locked), expired?
         POST /api/invitations/accept {token, name, password}
            └─► txn: create user (role, groups) + mark accepted + audit log → signed in → Home
Admin: resend (rotates token) · revoke · see status (pending / expired / accepted)
```

- Admins **never see or set passwords**. Today's "temporary password" form is retired once invites ship.
- Emails are normalized (trim + lowercase) everywhere. Uniqueness moves to `lower(email)` (see D7).
- Bulk invite returns a per-email result (`invited` / `skipped: already a member` / `skipped: pending invite`), shown inline as in mock 08.
- Invite creation and acceptance are rate-limited. Tokens are single-use.
- **One company per email (Q1):** inviting an email that's already registered anywhere is rejected with a neutral message ("This email can't be invited. It may already be in use"), so we don't reveal which company it belongs to. With email as the global identity, D7 (case-insensitive uniqueness) becomes a hard prerequisite.
- Email is sent through **Brevo** (Q3). See §3.5. This also closes the existing "password reset has no email" gap.

### 3.5 Email delivery with Brevo

```
API request (invite / reset / material change)
  └─► same DB transaction: business rows + email_outbox row (status=queued)     ← never lose an email
Outbox worker (in-process, every 5s, SELECT … FOR UPDATE SKIP LOCKED)
  └─► MailTransport.send()  ── console (tests) │ SMTP → Mailpit (dev/CI) │ Brevo API (staging/prod)
        └─► Brevo: POST https://api.brevo.com/v3/smtp/email  (header api-key)  → messageId stored
Brevo transactional webhook ─► POST /api/webhooks/brevo (shared-secret verified)
  └─► match on messageId → delivered / soft_bounce / hard_bounce / blocked / spam / invalid
        └─► invitation delivery status shown on Team → Pending invitations (mock 13)
```

| Topic | Decision |
| --- | --- |
| Integration | Brevo **transactional REST API** via plain `fetch` (no SDK dependency), behind a `MailTransport` interface. Local dev and CI use Mailpit over SMTP, so no test ever hits Brevo |
| Reliability | **Transactional outbox** table: sending happens after commit, retries with exponential backoff (5 attempts), failures are visible in the UI. The API request never waits on Brevo, and a Brevo outage doesn't lose invites |
| Templates | Kept **in the codebase** (HTML + plain-text, snapshot-tested) and sent as `htmlContent`, so copy is versioned with the app and renders identically in Mailpit. Brevo-hosted templates are possible later if non-engineers need to edit copy |
| Delivery feedback | Brevo webhook updates `email_outbox.status`. Hard bounce / blocked / invalid → invitation shows **"Bounced: check address"** with a *Fix & resend* action |
| Security | API key only in the secrets manager (`BREVO_API_KEY`). Webhook endpoint requires a shared secret and is idempotent. **Turn off click tracking** for transactional mail in Brevo, so invite/reset tokens aren't routed through tracking redirects |
| Deliverability | Authenticate the sending domain in Brevo (SPF, DKIM, DMARC DNS records). Sender e.g. `no-reply@<your-domain>` with a monitored `reply-to` |
| Limits & cost | Check the Brevo plan's daily sending cap against peak bulk-invite size (the free tier's cap is low). The outbox worker throttles to the plan's rate |
| Compliance | Add Brevo as a sub-processor (it receives names and emails) and sign their DPA |
| Config | `MAIL_TRANSPORT=console\|smtp\|brevo`, `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, `MAIL_FROM`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO`, `APP_BASE_URL` |

Emails in scope: **invitation** (mock 14), invitation reminder (day 5, optional), **password reset**, **material change / acknowledgment due**, role changed.

---

## 4. Milestones

Each milestone is shippable on its own, sits behind a feature flag where it changes behaviour, and has testable exit criteria.

### M0: Foundations & hardening (≈1 week)

**Goal:** make the base safe to build on. No visible features.

| Work item | Notes |
| --- | --- |
| Async error handling (D1) | Upgrade to Express 5 (forwards rejected promises natively) or add an `asyncHandler` wrapper. Add `process.on('unhandledRejection')` logging |
| Input validation | `zod` schemas for params/body/query. Non-numeric IDs return `404`, not a DB error |
| Safe error responses (D8) | Log details server-side; return `{ error: 'Internal server error', requestId }` |
| Upload safety (D2) | Allowlist by **magic bytes** (`file-type`) *and* extension: PDF, DOCX, XLSX, PPTX, MD, TXT, PNG, JPG. Preview `inline` only for PDF and images, everything else as attachment. Add `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` on file responses. Add `helmet`. Flag or quarantine already-stored HTML/SVG files |
| Session revalidation (D3) | `requireAuth` loads `{id, companyId, role}` from the DB on every request (one PK lookup) instead of trusting JWT claims |
| Version-number stop-gap (D4) | Wrap `uploadVersion` in a transaction with row lock. **Dedupe existing duplicates** before adding `UNIQUE (guideline_id, version_number)`, or the migration will fail on real data |
| Orphaned files (D5) | Delete all version files after the DB transaction commits. One-off script to sweep existing orphans (dry-run first) |
| Case-insensitive email (D7) | Normalize on write and lookup. Report existing collisions, merge manually, then add a unique index on `lower(email)` |
| Search escaping (D9), register in a transaction, rate-limit login/forgot-password | Small items |
| CI | GitHub Actions: lint, typecheck, server tests (Postgres service), client tests. Confirm `npm ci` works from the lockfile |

**Exit criteria:** a regression test exists for each of D1–D9 (they're all scriptable; see Appendix B). CI is green. Malformed input (`/api/guidelines/abc`, non-string JSON fields) returns 4xx and the process keeps running.

#### M0 status: ✅ implemented

| | Result |
| --- | --- |
| Tests | Server **71 → 158**, client **73 → 81**, all passing. Lint clean (one pre-existing client warning). `npm run build` passes |
| Proof the tests catch the bugs | The new `m0Hardening.routes.test.ts` was also run against the **pre-M0 code**: **26 of 29 fail there** (the D1 cases hang on the crash). The 3 that pass pin edge cases of the new ID parser |
| Live re-check | Every Appendix B reproduction was re-run against a real server: the anonymous crash now returns `400`/`404` and the process stays up; HTML upload returns `415`; the legacy HTML file previews as sandboxed `text/plain`; mixed-case login works; `search=%` returns 0 |
| Migration | `0003_m0_hardening.sql`, tested against a deliberately messy database (`src/db/__tests__/m0Migration.test.ts`): race duplicates collapsed, genuinely different versions kept and renumbered, healthy history untouched, and colliding emails make it **refuse and change nothing** |
| Operator tooling | `npm run db:check-emails` (pre-flight), `npm run uploads:audit [-- --quarantine]` (orphans / missing / legacy types; never deletes). Release steps in [`runbooks/m0-release.md`](runbooks/m0-release.md) |
| CI | `.github/workflows/ci.yml` at the repo root: `npm ci` → lint → migration-drift check → server tests (Postgres 16 service) → client tests → build |

**Where the implementation deviates from the plan above, and why**

| Planned | Delivered | Reason |
| --- | --- | --- |
| Express 5, `zod`, `helmet`, `file-type`, `express-rate-limit` | `asyncHandler` wrapper, small typed validators (`lib/validate.ts`), `securityHeaders` middleware, signature checks (`lib/fileTypes.ts`), an in-memory limiter (`lib/rateLimit.ts`) | **No dependency changes in M0.** The committed lockfile couldn't be installed from the registry available here, so adding packages would have meant regenerating the whole lockfile, an unreviewable change bundled with security fixes. Each piece is small and unit-tested; swapping in the libraries later is mechanical. Express 5 is better done as its own PR |
| Inline preview only for PDF and images | PDF, images **and plain text** inline. Text is always `text/plain` + `nosniff` + `CSP: sandbox` | Keeps existing behaviour (a test expects `.txt` previews inline) without risk: browsers never execute `text/plain` with `nosniff` |
| Quarantine already-stored HTML/SVG | Not needed. Serving now classifies files by their **bytes**, ignoring the stored MIME type, so legacy HTML can never render as HTML. `uploads:audit` lists such files for follow-up | Protects every legacy file without touching data |
| Sweep script deletes orphans | The audit **never deletes**; `--quarantine` moves orphans aside | Orphans can include uploads **lost to the D4 race**, which someone may want to recover |
| — | Also: downloads keep their file extension; password-reset tokens are claimed atomically; duplicate-email races return `409`, not `500`; the UI shows the server's reason for rejected uploads, duplicate emails and rate limits (login no longer says "wrong password" when it's rate-limited) | Small, directly related fixes |

**Not changed in M0 (deliberately):** permissions. Members can still upload, and delete their own uploads. D-5 (only Admins/Editors upload) and D-6 (only Admins archive/delete) arrive with the permission helper in M2 and the roles in M4, **as planned (D-7)**.

**Pre-existing issues found during M0**

1. ✅ **Fixed (D-8).** `npm run db:generate` failed in a clean install because `drizzle-kit` was hoisted to the root `node_modules` while `drizzle-orm` sat only under `server/node_modules`. `drizzle-orm@^0.45.4` is now a root devDependency. The lockfile was updated with npm 11 (the version bundled with Node 24.12.0); the only change is `drizzle-orm` moving to the root, at the same version. The CI symlink workaround is removed.
2. **Lockfile tarballs missing from the registry mirror in my environment** (`ws-8.23.1`, `scroll-into-view-if-needed-3.2.1`, `rollup-4.69.2`, …). This is a stale mirror on my side, not a lockfile problem: you confirmed installs work on your side, and CI's `npm ci` runs against the public registry.

### M1: UX foundation (≈2–2.5 weeks). Mocks 01, 02, 03, 12

**Goal:** a noticeably better app using **today's data model**, so users feel the improvement early. Most of this is front-end; back-end additions are small.

| Area | Work |
| --- | --- |
| Design system | `ConfigProvider` theme tokens (colour, radius, font). Fix the body margin. Shared `formatDate`/`RelativeTime` (relative time, exact timestamp on hover). Status/role tag components in `ui/` with Storybook stories |
| App shell | Light sider with workspace block, grouped nav, user menu in footer, breadcrumbs, ⌘K search placeholder. **Responsive**: collapsible sider, bottom tab bar under 768px, tables become cards |
| Guidelines list | 6 columns, **one** overflow menu per row, "New guideline" opens a **drawer** (the inline form goes). Filters: status, "needs my acknowledgment", review overdue. Filters, search and page live in the URL (`useSearchParams`) |
| Guideline detail page | `/guidelines/:id` with tabs Overview (inline preview, details, acknowledge banner), Versions, Acknowledgments. Replaces four modals and makes guidelines linkable |
| Home dashboard | Pending acknowledgments (sorted by due/updated), recently updated, personal progress. Backend: `?needsMyAck=true` filter plus a small `/api/me/summary` |
| Activity log | Human sentences ("Sam published v4 of *Data Protection Policy*"), entity links, filters for actor/action/date |
| Errors & feedback | Show server error messages. Axios interceptor: `401` → "session expired" → login. Skeleton loaders instead of spinners |
| Data fetching | *Recommended:* TanStack Query, replacing the hand-rolled `refresh()` + `useState` pattern repeated on every page (caching, invalidation, less code) |
| Accessibility | Labels on icon-only buttons, visible focus, contrast AA. `vitest-axe` checks on key pages |

**Exit criteria:** no table row has more than one action cluster. Usable at 390px (no horizontal scroll on Home/Guidelines/Detail). axe reports zero serious violations on the five main pages. Existing tests updated and new page tests added.

#### M1 status: ✅ implemented

| Exit criterion | Result |
| --- | --- |
| One action cluster per row | ✅ The 7 inline buttons became one `⋯` menu (asserted in `GuidelinesTable.test.tsx`) |
| Usable at 390px, no horizontal scroll | ✅ Measured in Chromium at 390×844 and 1440×900 on every page, as Admin and Member: **0px overflow on all 28 checks** (the Team table overflowed by 139px; fixed) |
| Zero serious axe violations | ✅ **0 serious/critical on all 28 page × role × viewport checks in a real browser, including colour contrast.** Also enforced in CI by axe checks in the page tests (jsdom; contrast is checked in the browser run) |
| Tests | Client **81 → 145**, server **158 → 169**, all passing on Node 24.12.0. Lint clean (one pre-existing warning). Build passes |

**End-to-end check in a real browser** (8 flows, passed 3 runs in a row): upload through the drawer; rejected file type shows the server's reason; acknowledge from the detail page updates the nav badge; breadcrumb navigation; **a user removed while signed in is told their session expired and sent to login**; login returns to the originally requested page; legacy URLs redirect, unknown URLs show a 404 page; delete with confirmation.

Screenshots of the built app: [`m1-screenshots/`](m1-screenshots/) (compare with mocks 01, 02, 03, 12 and `current-state/`).

**Delivered:** new theme tokens and body-margin fix; app shell (company block, grouped nav with pending-acknowledgment badge, account menu, breadcrumbs, document titles, ⌘K guideline search, skip link); responsive layout (icon sidebar on tablets, bottom tab bar and card lists on phones); Home dashboard with onboarding for new companies; redesigned Guidelines list (URL-driven search/filter/page, upload drawer, admin acknowledgment progress); Guideline detail page (inline preview, acknowledge banner, Versions and Acknowledgments tabs, "Copy pending emails"); readable Activity log with type/person/date filters; session-expiry handling; TanStack Query with targeted cache invalidation (and the cache is cleared on logout/login, so one user's data never survives into another's session).

**API additions:** `GET /api/guidelines/:id`, `GET /api/guidelines/summary`; list filters `needsMyAck`, `reviewOverdue`; a computed `updatedAt` (latest version upload, so no schema change); admin-only `acknowledgedCount` / `memberCount`; activity filters `type`, `userId`, `from`, `to` plus the referenced guideline's current title.

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| `/company/*` routes in M2 | Done in **M1**, with redirects from the old URLs | The new navigation already groups pages under *Company*; moving URLs twice would break bookmarks twice |
| `/api/me/summary` | `/api/guidelines/summary` | It's guideline data; it belongs with the guidelines module |
| "Filters: status" | Filters: needs my acknowledgment, review overdue | Guideline status (draft/published/archived) arrives with M2 |
| `vitest-axe` | `axe-core` directly (tiny helper in `src/test/axe.ts`) plus a real-browser audit | One less dependency; jsdom can't measure contrast anyway |
| All pages on TanStack Query | New and redesigned pages use it; Team, Settings and Profile keep their existing data loading | Those pages are rebuilt in M4; converting them now would be throwaway work |

**Findings worth knowing**

- **Ant Design's defaults fail WCAG AA** in several places: the gold/orange/green tag text (2.7–3.6:1), secondary text (3.4:1), description labels (3.4:1) and the error red (3.3:1). These are fixed through theme tokens and three CSS overrides (`theme.ts`, `index.css`). The same applies to static `Modal.confirm`/`message`, which now render inside the theme via `ConfigProvider.config({ holderRender })`.
- **Nested interactive controls** (`<a><button/></a>`, already present in the original code) are replaced by a `LinkButton` primitive: one element, correct semantics, client-side navigation.
- **Test reliability:** mocks weren't cleared between tests, so call assertions could pass because of an *earlier* test. `clearMocks` is now on, the async query timeout is raised for antd under jsdom, and the test timeout is 30s (CI runners are slower).

**Known limitations / follow-ups**

- PDF previews use the browser's built-in viewer. The headers are verified (`application/pdf`, `inline`, `SAMEORIGIN`); the sandboxed Chromium here doesn't paint PDFs, so rendering was checked manually: ✅ you confirmed PDF previews render after M4.
- Bundle is 1.5 MB (476 kB gzipped); the >500 kB warning pre-dates M1. Route-level code splitting is a cheap follow-up.
- Sign-ins dominate the Activity log in normal use. Consider hiding them by default (the filter already exists).

### M2: Guidelines module in Company workspace (≈1.5 weeks). Mock 02

**Goal:** give guidelines structure, and lay down the permission abstraction that M3–M5 depend on.

Schema (expand-only migration):

```sql
CREATE TABLE guideline_categories (
  id serial PK, company_id int NOT NULL REFERENCES companies ON DELETE CASCADE,
  name varchar(100) NOT NULL, position int NOT NULL DEFAULT 0,
  visibility varchar(16) NOT NULL DEFAULT 'everyone',   -- used in M5
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON guideline_categories (company_id, lower(name));
ALTER TABLE guidelines
  ADD COLUMN category_id int REFERENCES guideline_categories,   -- backfilled to "General" per company
  ADD COLUMN owner_id   int REFERENCES users,                   -- backfilled from uploaded_by  (fixes D6)
  ADD COLUMN created_by int REFERENCES users,
  ADD COLUMN status varchar(16) NOT NULL DEFAULT 'published',   -- draft | published | archived
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX ON guidelines (company_id, category_id, status);
```

- Category CRUD plus reorder (Admin). The library gets a category panel and views (Drafts, Review due, Archived).
- **Archive replaces delete** as the default action. Both archive and permanent delete are **Admin-only** (D-6). Permanent delete needs typed confirmation.
- Edit rights stop depending on "last uploader" (D6 fixed). Interim rule until M4 ships roles: Admin **or** the guideline's owner. M4: Admin, or an Editor who owns the guideline. M5: Admin, or an Editor in one of the category's editor groups (D-10).
- Introduce `permissions.ts` (`can`, `requirePermission`) **mapped to today's roles** (`admin` = everything; `member` = today's behaviour). Migrate all handlers to it. This is a behaviour-neutral refactor with tests proving no change.
- Server code moves to `modules/company/…`. (The `/company/…` UI routes and redirects already shipped in M1.)

**Exit criteria:** existing guidelines appear under "General" with correct owners. All handlers use `can()`. Archive/restore work. The D6 regression test passes.

#### M2 status: ✅ implemented

| Exit criterion | Result |
| --- | --- |
| Existing guidelines appear under "General" with correct owners | ✅ Migration `0004` creates **General** per company and restores the *original author* (uploader of v1, not the last uploader) as owner and creator. Tested on a seeded pre-M2 database (`m2Migration.test.ts`) |
| All handlers use `can()` | ✅ Every route is guarded by `requirePermission(...)`; resource rules (`canEditGuideline`, `guidelineCapabilities`) live in `auth/permissions.ts`. `requireRole` is gone |
| Archive / restore work | ✅ Archive replaces delete in the UI; archived guidelines leave lists, counts and acknowledgments; Admins restore them from **Archived**. Permanent delete is Admin-only and needs the title typed in |
| D6 regression test | ✅ `ownership (fixes D6)`: the owner keeps edit rights after someone else uploads a version |

**Delivered:** categories (create, rename, reorder, delete with "move guidelines to…", case-insensitive unique names, the last category can't be deleted); library with a category panel and views (Review overdue, Archived; Drafts came with M3) driven by the URL; owner on every guideline (Admins can hand it over, only to someone who can edit); per-guideline capabilities (`permissions: {edit, archive, delete, viewReports}`) sent with every guideline so the UI only offers what the server allows; server code reorganised into `modules/auth` and `modules/company/{guidelines,categories,team,settings,activity}`.

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| Permission names like `guidelines.publish` | `guidelines.create`, `guidelines.edit` (own) and `guidelines.editAny`, plus `archive`, `delete`, `viewArchived`, `viewReports`, `categories.manage`, `team.view/manage`, `company.manage`, `activity.view` | Publishing is part of editing (no approval step, Q2); "edit own" vs "edit any" is the distinction that matters until M5 |
| `draft` status in M2 | `published` / `archived` in M2; `draft` (a never-published guideline) arrived with M3 | Drafts only make sense with the publish flow |
| Behaviour-neutral permission refactor | Neutral for members' reading and uploading, but **archive and delete became Admin-only** already in M2 | As decided in D-6/D-7 |

### M3: Guideline version control (≈2.5 weeks). Mocks 03, 04, 05, 06

Schema:

```sql
-- guideline_versions becomes the single source of truth for every version, including current and draft
ALTER TABLE guideline_versions
  ADD COLUMN status varchar(16) NOT NULL DEFAULT 'superseded',  -- draft | published | superseded
  ALTER COLUMN version_number DROP NOT NULL,                     -- NULL while draft
  ADD COLUMN change_summary text,
  ADD COLUMN change_type varchar(16),                            -- initial | minor | material
  ADD COLUMN original_filename text, ADD COLUMN sha256 char(64),
  ADD COLUMN restored_from_version_id int REFERENCES guideline_versions,
  ADD COLUMN created_by int REFERENCES users,
  ADD COLUMN published_by int REFERENCES users, ADD COLUMN published_at timestamptz;
CREATE UNIQUE INDEX ON guideline_versions (guideline_id, version_number) WHERE version_number IS NOT NULL;
CREATE UNIQUE INDEX one_draft      ON guideline_versions (guideline_id) WHERE status = 'draft';
CREATE UNIQUE INDEX one_published  ON guideline_versions (guideline_id) WHERE status = 'published';

ALTER TABLE guidelines ADD COLUMN current_version_id int REFERENCES guideline_versions,
                       ADD COLUMN ack_required_from_version int;   -- number of latest *material* version

ALTER TABLE guideline_acknowledgments ADD COLUMN guideline_version_id int REFERENCES guideline_versions;
-- unique becomes (user_id, guideline_version_id); rows are never deleted again
CREATE TABLE guideline_version_texts (version_id int PK REFERENCES guideline_versions ON DELETE CASCADE, content text);
```

API:

| Method & path | Purpose | Permission |
| --- | --- | --- |
| `GET /guidelines/:id/versions` | History (drafts included only for editors+) | view |
| `POST /guidelines/:id/drafts` | Create/replace the draft (file + optional metadata) | create |
| `PATCH /guidelines/:id/drafts` · `DELETE …/drafts` | Edit / discard draft | create |
| `POST /guidelines/:id/publish` `{changeSummary, changeType, baseVersionId, dueDate?, notify?}` | Transactional publish, `409` on stale base | publish |
| `POST /guidelines/:id/versions/:vid/restore` | Copy an old version into a new draft | create |
| `GET /guidelines/:id/compare?from=&to=` | Metadata diff + text diff when available | view |
| `GET /guidelines/:id/versions/:vid/preview` · `/download` | Safe file serving (M0 rules) | view |
| `POST /guidelines/:id/acknowledge` | Acknowledges the **current** version | view |

**Data migration (the riskiest step in the whole plan):** for each guideline, order the existing archived rows by `(created_at, id)`, append the current file, and **renumber 1..n**. This also repairs any D4 duplicates, and any renumbering is audit-logged. Then mark the last one `published` and the rest `superseded`, set `change_type='material'` and `change_summary='Imported (before version control)'`, and point existing acknowledgments at the current version. This is expand/contract: the old columns on `guidelines` (`file_path`, `mime_type`, `file_size`, `version`) are kept in sync until M6, then dropped.

- **UI:** Versions tab timeline, publish drawer, compare page, "What changed" panel, re-acknowledge banner.
- **Text extraction:** `pdf-parse` / `mammoth`, run on upload with a size and time cap. Failures degrade gracefully to side-by-side preview only.
- **Notifications:** on material publish, email and in-app notification (uses the M4 mailer; if M4 hasn't landed yet, this ships behind a flag).

**Exit criteria:** 20 parallel publishes produce contiguous version numbers with no lost updates (test). Acknowledgment history survives publishes. Minor change keeps "up to date" status and material change resets it (tests). Migration rehearsed on a copy of production data.

#### M3 status: ✅ implemented

| Exit criterion | Result |
| --- | --- |
| 20 parallel publishes → contiguous numbers, no lost updates | ✅ Test `20 parallel publishes produce contiguous version numbers…`: each publish locks the guideline row; a publish based on an outdated version gets `409` with the current version, and the drawer explains it |
| Acknowledgment history survives publishes | ✅ Acknowledgments are stored per version and never deleted; the report shows who is up to date and the last version each person acknowledged |
| Minor keeps "up to date", material resets it | ✅ Tested. "Up to date" = acknowledged any version ≥ the latest *material* version (`ack_required_from_version`) |
| Migration rehearsed on production data | ⏳ Tested against seeded pre-M3 databases (`m3Migration.test.ts`: publish dates reconstructed, acknowledgments kept, uniqueness enforced). A rehearsal on a copy of production is a release step in [`runbooks/m2-m4-release.md`](runbooks/m2-m4-release.md) |

**Delivered:** immutable versions (draft → published → superseded, content hashes, original file names); **drafts** for new versions and for brand-new guidelines ("Save as draft", visible only to people who can edit); publish drawer (mock 06) with change note, **minor / material** (material pre-selected), optional due date and "Notify people"; **Versions tab** (mock 04) with preview/download of any version, restore-to-draft, discard draft, acknowledgment counts per version; **Compare page** (mock 05) with metadata diff and line + word-level text diff, side-by-side mode, collapsed unchanged lines; **re-acknowledge banner** with "See what changed" and the due date; "What changed" card; Home sorts pending acknowledgments by due date and shows the change note.

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| `pdf-parse` for text extraction | `unpdf` (PDF) and `mammoth` (.docx), plain text/Markdown read directly; capped at 15 MB input / 500k characters | `unpdf` is maintained, dependency-free and works on Node 24; `pdf-parse` is unmaintained |
| Extract text on upload only | On upload **and lazily on first comparison** | Versions stored before M3 become comparable without a backfill job |
| Diff library unspecified | `diff` (jsdiff) with word-level highlights inside changed lines | Small, well known, fast enough with a size cap (`too_large` state) |
| Drafts only for new versions | Also for brand-new guidelines (status `draft` until first publish); discarding that draft deletes the guideline | Lets people prepare a policy before anyone can see it |
| Email **and in-app** notification on material change | Email only, opt-in per publish, through the M4 outbox | In-app notifications need a notifications model; the re-acknowledge banner and Home already surface the change |
| Remove the single-step upload endpoint | `POST /guidelines/:id/versions` kept: uploads and publishes in one transaction (material unless `changeType=minor`) | Backwards compatibility for scripts; the UI uses drafts + publish |

### M4: Team, invitations & roles (≈3 weeks). Mocks 07, 08, 10, 13, 14

Schema:

```sql
-- roles: switch pg enum → varchar + CHECK (avoids ALTER TYPE ... ADD VALUE transaction limits)
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE varchar(16) USING role::text;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'viewer';
ALTER TABLE users ADD CONSTRAINT role_chk CHECK (role IN ('admin','editor','viewer'));
ALTER TABLE users ADD COLUMN name varchar(120), ADD COLUMN status varchar(16) NOT NULL DEFAULT 'active',
                  ADD COLUMN session_version int NOT NULL DEFAULT 0, ADD COLUMN last_active_at timestamptz;

CREATE TABLE invitations (
  id serial PK, company_id int NOT NULL REFERENCES companies ON DELETE CASCADE,
  email varchar(255) NOT NULL, role varchar(16) NOT NULL, message text,
  token_hash char(64) NOT NULL UNIQUE, invited_by int NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL, accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_open_invite ON invitations (lower(email))          -- one company per email (Q1)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE email_outbox (                                                  -- Brevo delivery (§3.5)
  id bigserial PK, company_id int REFERENCES companies ON DELETE CASCADE,
  kind varchar(32) NOT NULL,                 -- invitation | password_reset | material_change | ...
  to_email varchar(255) NOT NULL, payload jsonb NOT NULL,
  related_type varchar(32), related_id int,  -- e.g. ('invitation', 42)
  status varchar(16) NOT NULL DEFAULT 'queued', -- queued | sent | delivered | bounced | blocked | failed
  attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  provider_message_id text, last_error text,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, delivered_at timestamptz
);
CREATE INDEX ON email_outbox (status, next_attempt_at);
CREATE UNIQUE INDEX ON email_outbox (provider_message_id) WHERE provider_message_id IS NOT NULL;
```

**Role migration:** `admin` stays **admin**, including the person who registered the company (D-4). Because only Admins and Editors may upload or edit (D-5), `member` is split: members who **created or own at least one guideline → editor** (their current work isn't blocked), and **all other members → viewer**. Admins see a one-time banner listing who was made an Editor, with a quick way to change it.

| Work | Notes |
| --- | --- |
| Invitations API | create (bulk), list, resend, revoke, public lookup, accept. See §3.4 |
| Member management | `PATCH /users/:id {role}`, deactivate/reactivate. Guards: at least one active Admin always remains; you can't deactivate or demote yourself |
| Deactivate, not delete (D10) | Keeps authorship and acknowledgment history intact. Deactivation bumps `session_version`, which signs the user out immediately |
| Session | JWT carries `sv`. `requireAuth` rejects if `status != 'active'` or `sv` is stale |
| Mailer (Brevo) | `MailTransport` interface: console / SMTP-Mailpit / Brevo API. Outbox worker with retries, Brevo webhook endpoint, delivery status on invitations, templates (invite, reset, material change). See §3.5 |
| Brevo setup (ops) | Account, domain authentication (SPF/DKIM/DMARC), API key in secrets, webhook URL + secret, click tracking off, plan limits checked. **Start in week 1**: DNS verification can take days |
| Client | Team page (members + pending-invitations tab with delivery status), invite modal, accept-invite page, Profile gets a name field, `<Can>` gating everywhere |
| Retire | `POST /users` with admin-set password: behind a flag, removed after invites go GA |

**Exit criteria:** end-to-end invite → accept → sign-in works with Mailpit in CI. On staging, a real invite goes through Brevo and reaches an inbox with SPF/DKIM passing. A simulated Brevo outage queues the email and delivers it on recovery. A hard-bounce webhook marks the invite "Bounced". A deactivated user's next request returns `401`. Every role guard has a test. Viewers get `403` on every create/edit/publish endpoint, and the Viewer UI has no create/edit affordances.

#### M4 status: ✅ implemented

| Exit criterion | Result |
| --- | --- |
| Invite → accept → sign-in end to end | ✅ In a real browser against the full stack: invite from the Team page → email queued and sent by the outbox worker → link from the email → accept page → signed in with the invited role (flow 5 below). In the test suite with the in-memory mail transport. **Mailpit in CI**: added in M6 (the `e2e` job) |
| Real invite through Brevo on staging, SPF/DKIM passing | ✅ You verified the mail flows after M4. (SPF/DKIM results weren't part of what you reported; one message's headers will show them.) The Brevo transport is also tested against a mocked HTTP API (request shape, `api-key` header, error classification) |
| Simulated Brevo outage: queued, delivered on recovery | ✅ Tested: the failed send is retried with backoff, shown as *Queued · retry 2 of 5* on the invitation, and delivered on the next attempt |
| Hard-bounce webhook marks the invite "Bounced" | ✅ Tested end to end (webhook → outbox → invitation list → *Fix & resend*); also verified in the browser |
| Deactivated user's next request returns `401` | ✅ Tested; in the browser the person sees "session expired" immediately, and sign-in says the account is deactivated |
| Every role guard has a test; Viewers get `403` on every create/edit/publish endpoint | ✅ `roles.routes.test.ts` checks 18 write/admin endpoints for Viewers, Editor limits (own guidelines only; no archive, delete, invite, categories, activity or settings) and the exact permission sets |
| Viewer UI has no create/edit affordances | ✅ Component tests plus the browser e2e (no *New guideline*, *New version*, *Edit*, Team or admin pages for Viewers) |

**Delivered**

- **Roles** Admin / Editor / Viewer (migration `0006`: members who created or own a guideline → Editor, others → Viewer; one audit entry per company powers a one-time banner on Team). Editors see the team read-only and acknowledgment reports.
- **Team page** (mocks 07, 13): stats, members with role picker (confirmation explains what the role can do), status, last active, acknowledgment progress, *Send password reset*, *Deactivate (signs out now)* / *Reactivate*; you can't change your own role or deactivate yourself, and a company always keeps one active Admin (checked under a row lock, so two Admins demoting each other can't both succeed).
- **Invitations** (mocks 08, 10, 13): bulk invite with a pre-send check that shows who'll be skipped and why (already a member, pending, invalid, or a neutral "can't be invited" for addresses in use elsewhere); role cards; personal message; *Copy invite link instead*. Pending invitations with filters (Open / Needs attention / Expired / Revoked), delivery status from the outbox and Brevo webhooks, *Resend* (new link, old one stops working; 3 resends per day), *Fix & resend* for bounces, *Copy invite link*, *Revoke*. Public accept page with locked email, name, password strength, *Decline*. Tokens are random, single-use, stored only as SHA-256 hashes, expire after 7 days; expired invitations can be renewed by inviting again.
- **Sessions**: the JWT carries a session version; deactivation and password changes (including resets) sign people out everywhere; pre-M4 cookies keep working. `last_active_at` is written at most every 5 minutes.
- **Email** (§3.5): `email_outbox` written in the business transaction; in-process worker (every 5 s, `FOR UPDATE SKIP LOCKED`, 5 attempts with 30 s → 4 min backoff, a lease for crashed sends); transports `console` / `memory` (tests) / `mailpit` / `brevo`; `POST /api/webhooks/brevo` (shared secret, idempotent, never moves a status backwards); templates for invitation (mock 14), password reset, guideline change and role change, HTML + text, everything escaped, snapshot-tested. Forgot-password now sends a real email.
- **Profile** gets a name (no password needed to change it); sign-up asks for it too; names replace email-derived names across the app.
- **Retired**: `POST /api/users` returns `410` unless `LEGACY_USER_CREATE=true`; `DELETE /api/users/:id` is gone (deactivate instead).

**Verification (M2–M4 together)**

| Check | Result |
| --- | --- |
| Automated tests | Server **169 → 294** (migrations 0004–0006 each tested against a seeded database of the previous shape), client **145 → 199**. All passing on Node 24.12.0; lint clean (the one pre-existing warning); `tsc` and the production build pass |
| Browser end-to-end, 9 flows, **3 runs in a row** | (1) Admin publishes a new guideline from the drawer; (2) a rejected file type shows the server's reason; (3) a Viewer acknowledges, has no edit controls, and the nav badge drops; (4) a material change → the Viewer gets the re-acknowledge banner → *See what changed* shows the text diff; (5) invite an Editor → email via the outbox → accept → signed in with *New guideline* available; (6) deactivating her signs her out on the next click and sign-in explains why; (7) sign-in returns to the requested page and the activity log shows team events; (8) legacy URLs redirect, unknown ones 404; (9) archive, then delete with typed confirmation |
| Accessibility & layout | **52 page × role × viewport checks** (Admin, Editor, Viewer, and the public invite page; 1440×900 and 390×844): **0 serious/critical axe violations, 0px horizontal overflow**. Two issues found and fixed on the way: greyed-out deactivated rows failed contrast (now a grey avatar instead of opacity), and the invitation filters were clipped on phones |
| Brevo webhook | *Delivered* and *hard bounce* events posted to the running server update the invitation list (screenshot `m4-03`). Wrong secret → `401` and no secret configured → endpoint disabled (`404`) are covered by tests |

Also fixed along the way: a race where a rejected upload's file was deleted just *after* the error response (now deleted before responding), old versions without extracted text couldn't be compared (now extracted on first comparison), and the acknowledgment-progress bar in the version history squeezed its label.

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| Mailpit over SMTP | Mailpit's HTTP send API (`POST /api/v1/send`) | Same result without adding an SMTP library; Brevo is also HTTP |
| Groups in the invite modal and Team page (mocks 07, 08, 13) | Not yet: no *Groups* column, group picker or *Manage groups*; the invite preview says how many published guidelines they'll see | Groups and category access are M5 |
| Owner of a guideline must be an Editor "who can edit that category" | Must be an active Admin or Editor | Category editor groups arrive in M5 (D-10 interim rule) |
| `email_outbox.payload jsonb NOT NULL` | The rendered subject, HTML and text are stored when the email is queued; the body is **deleted once sent** (`payload` is nullable) | Template changes never alter an email that's already queued, and live invite/reset links don't linger in the database |
| — | Also: role-change email, invitation decline, resend limit, dry-run address check, password changes sign out other devices | Small additions that close obvious gaps |

### M5: Permission-scoped guideline access (≈2–2.5 weeks). Mocks 09, 11, 08 (access preview)

Schema: `groups (id, company_id, name)`, `group_members (group_id, user_id)`, `category_access (category_id, group_id)` (who can **see** a restricted category), `category_editors (category_id, group_id)` (who can **edit** a category, D-10), and `invitation_groups (invitation_id, group_id)` so invitees join their groups on acceptance.

| Work | Notes |
| --- | --- |
| Scope helpers | `visibleGuidelinesWhere(user)` = same company **AND** (admin **OR** category is `everyone` **OR** category ∈ user's visibility *or* editor groups) **AND** (status = published **OR** user can edit it). `editableGuidelinesWhere(user)` = same company **AND** (admin **OR** (role = editor **AND** category ∈ user's editor groups)). Every write endpoint (create, edit, draft, publish, restore) checks `editable`; the create form only offers editable categories |
| Editor-group migration | So no Editor silently loses access when M4's ownership rule is replaced: for each category, create a group *"&lt;Category&gt; editors"* containing the Editors who own guidelines there, and set it as the category's editor group. Admins then adjust in Roles & access |
| Apply everywhere | list, counts, search, detail, download, preview, versions, version download, compare, acknowledge, acknowledgment report, home summary. All go through `loadGuidelineForUser` and return **404** when not visible |
| Correct denominators | Acknowledgment reports count only **active users who can see** the guideline (today they count every user in the company) |
| Admin UI | Groups management, category visibility editor, "who can see this" on each guideline's Access tab, access preview in the invite modal |
| **Permission-matrix test suite** | Table-driven: {admin, editor-in-editor-group, editor-not-in-editor-group, viewer-in-group, viewer-not-in-group, other-company user, deactivated} × {everyone, restricted, draft, archived} × every guideline endpoint (read **and** write) → expected status. This is the milestone's key deliverable |

*Stretch goal (defer if time is tight):* "Preview as user".

**Exit criteria:** the matrix suite passes, with no endpoint missing from it (enforced by a test that walks the Express router). No restricted title appears in any response for out-of-group users, including search and counts.

#### M5 status: ✅ implemented

| Exit criterion | Result |
| --- | --- |
| The matrix suite passes, with no endpoint missing | ✅ `permissionMatrix.test.ts`: 7 kinds of person (Admin, Editor in the editor group, Editor outside it, Viewer in the access group, Viewer outside it, another company's Admin, a deactivated person) × 4 kinds of guideline (open, restricted, never-published draft, archived) × **all 20 single-guideline endpoints**, reads and writes: **560 cases**. Expectations come from two hand-written tables (who *sees*, who *edits*), not from the code under test. A second test walks the Express router and fails if an endpoint exists without a row (or a row without an endpoint). Sanity check: disabling the category check in `scope.ts` makes the suite fail |
| No restricted title in any response for out-of-group people | ✅ Tested on list, search, "needs my acknowledgment", filtering by the restricted category, Home summary and the category list (the restricted category's *name* doesn't leak either); direct links are 404; material-change emails go only to people who can see the guideline |

**Delivered**

- **One place decides visibility**: `server/src/auth/scope.ts` (`loadScope`, `visibleGuidelinesWhere`, `canSeeGuideline`, `canEditGuideline`, `userCanSeeCategorySql`). The scope is loaded once per request. Every single-guideline endpoint goes through `loadGuidelineForUser` (404 when invisible, including other companies, which used to get 403).
- **Editors edit by membership (D-10)**: only in categories whose editor groups they belong to (membership also grants visibility). New guidelines go only into categories you can edit; moving a guideline needs edit rights in the target; owners must be able to edit the category.
- **Migration 0007** seeds "*&lt;Category&gt; editors*" groups from M4's ownership rule (tested), and records them in the activity log.
- **Correct denominators**: acknowledgment counts, reports, team progress ("3 of 5 *they can see*") and notification recipients use the guideline's audience: active people who can see its category.
- **Admin UI** (mock 09): *Roles & access* page with the role matrix (from `GET /api/roles`, the server's permission map, so it can't drift), category access ("Visible to" / "Edited by") with an edit dialog, groups (create, rename, members, delete with a warning about what it opens), and the stretch goal **Preview access as…** (per-category view of what one person sees and edits). Team: groups column, *Edit groups*, group filter, *Manage groups*. Invite dialog: groups, plus a server-computed preview ("These 3 people will be able to see 17 of 20 guidelines", mock 08). Guideline **Access** tab. Lock icon on restricted categories in the library (mock 11); Editors without an editable category don't get *New guideline*.

Screenshots: [`m5-m6-screenshots/`](m5-m6-screenshots/) (compare with mocks 08, 09 and 11).

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| `editableGuidelinesWhere(user)` requires role = editor | Requires the `guidelines.edit` permission (Editors today) | Same result; keeps role names out of the rules |
| Access preview in the invite modal only | Also *Preview access as…* for existing people (the stretch goal), from the same server function | Cheap once the preview existed |
| — | Cross-company requests answer 404 instead of 403 everywhere | "Invisible means absent" (§3.2); a 403 confirmed that the id exists |

### M6: Hardening & rollout (≈1 week)

- Playwright E2E for the golden paths: register → invite → accept → read → acknowledge; edit → draft → publish material → re-acknowledge; restricted-category isolation.
- **Migration rehearsal** on an anonymized production snapshot, with timing and rollback plan recorded. Contract phase: drop the legacy guideline file columns and the old `member` role.
- Feature flags per company (`versioning_v2`, `invitations`, `scoped_access`): internal company → 10% → all.
- Index review (`EXPLAIN` on list/search with scope filters), upload storage abstraction (S3-ready), README and API docs, admin help text.

#### M6 status: ✅ implemented (production rehearsal is yours to run)

| Item | Result |
| --- | --- |
| Playwright E2E for the golden paths | ✅ `e2e/` workspace: (1) register → publish → invite (email) → accept → read → acknowledge, at desktop **and phone width**; (2) draft → publish a material change with notification → the Viewer is emailed, sees the re-acknowledge banner and the diff, acknowledges v2; (3) restricted-category isolation (absent from list, search and direct link; appears once the person joins the group). Real server, client and Postgres on their own ports and database; email through **Mailpit in CI** (new `e2e` job with Postgres and Mailpit services), or a small Mailpit-compatible inbox locally. This also closes M4's "invite → accept → sign-in with Mailpit in CI" |
| Migration rehearsal | ✅ Tooling: `npm run db:rehearse` copies a database (from a URL, a dump, an idle template or generated data), **anonymizes it** (keeping case-only email collisions, so the M0 check still bites), applies each pending migration with timings, and runs 10 integrity checks, 11 with `--upload-dir` (nothing lost, every guideline has its version, contiguous numbers, an active Admin per company, every file present…). Tested, including a migration that refuses. ⏳ Running it on **your** production snapshot is a release step ([`runbooks/m5-m6-release.md`](runbooks/m5-m6-release.md)) |
| Contract phase | ✅ Migration `0008` drops `file_path`, `mime_type`, `file_size`, `version` and `uploaded_by` from `guidelines`; everything reads files from `guideline_versions`. It **refuses** (changing nothing) if any guideline still depends on them. The old `member` role was already removed in M4 (`0006`) |
| Feature flags per company | ✅ for `scoped_access` (see deviations): `FEATURE_SCOPED_ACCESS=on\|off\|10%` default plus per-company overrides (`npm run features`), exposed to the client; switching it off restores M4 visibility for that company without a deploy |
| Index review | ✅ Found with `EXPLAIN ANALYZE` on a rehearsal database (500 companies, 15k people, 30k guidelines, 600k acknowledgments): the Admin library list took **2.0–2.3 s**, 1.5 s of it JIT compilation triggered by cost estimates of the per-guideline audience subqueries. Fixed with `users(company_id, status)`, `guidelines(company_id, status, updated_at)` and `audit_logs(company_id, created_at)` indexes (`0009`) and driving the acknowledgment subqueries from the guideline's versions: every page request now **8–42 ms**, worst query 7.6 ms. The same rehearsal cut the M4 role migration from **13.8 s to 0.2 s** (an `EXISTS … OR …` rewritten as a hashed `IN`) |
| Upload storage abstraction | ✅ `lib/fileStore.ts`: one interface for commit, read, stream, size, remove and list; everything that touches stored files uses it. Local disk driver today (`STORAGE_DRIVER=local`), with a contract test a future S3 driver must pass |
| README, API docs, admin help | ✅ [`docs/api.md`](../api.md) (all 61 endpoints with permissions), README (features, operations, e2e, rollout), two runbooks; in-app explanations on Roles & access, the category access dialog, the Access tab and the invite preview |

**Verification (M5–M6 together)**

| Check | Result |
| --- | --- |
| Automated tests | Server **294 → 330** in 44 files (permission matrix, migrations 0007/0008 and the rehearsal tool each tested), client **199 → 211**. All passing on Node 24.12.0; lint clean (the one pre-existing warning); `tsc` and the production build pass |
| Playwright e2e | 4 tests (3 golden paths + the phone-width run), **3 runs in a row** green |
| Browser audit | **58 page × role × viewport checks**, now including Roles & access and the Access tab: 0 serious/critical axe violations, 0px overflow. Fixed on the way: antd's tab overflow menu on phones (a critical ARIA violation) is avoided with shorter tab labels, and a bounce message's contrast on the red row |
| Rehearsal | Generated pre-M0 database (500 companies, 15k people, 30k guidelines, 600k acknowledgments), every migration 0003–0010: **PASSED**, all integrity checks green; timings in the runbook |

**Deviations from the plan above**

| Planned | Delivered | Why |
| --- | --- | --- |
| Flags `versioning_v2`, `invitations`, `scoped_access` | `scoped_access` only, on a generic per-company flag mechanism | Versioning and invitations can't be switched off meaningfully after their migrations: M3 converted the data model and the old code paths are gone, and M4 replaced password-based user creation (its env-wide fallback `LEGACY_USER_CREATE` already exists). Restricted visibility is the behaviour that can hide content from people, so that's the one that needs a per-company kill switch |
| Rehearsal on an anonymized production snapshot | The tool and a synthetic large-scale rehearsal; the production run is a release step | No access to production data from here |
| "S3-ready" storage | Interface + local driver + contract test; no S3 driver | Adding the AWS SDK without a bucket to test against would be untested code |

---

## 5. Timeline & dependencies

Illustrative start date; durations are working days.

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  excludes    weekends
  axisFormat  W%W
  section Engineer A
  M0 Hardening                 :m0, 2027-01-04, 5d
  M2 Guidelines module         :m2, after m0, 8d
  M3 Version control           :m3, after m2, 13d
  M5 Scoped access             :m5, after m3, 9d
  M6 Rollout                   :m6, after m5 m5b, 5d
  section Engineer B
  M1 UX foundation             :m1a, 2027-01-04, 12d
  M4 Team & roles + Brevo      :m4, after m2, 15d
  Brevo account + DNS (ops)    :crit, ops, 2027-01-04, 5d
  M5 Admin UI + tests          :m5b, after m4, 9d
```

Dependencies:

- **M0 → everything.** Don't build features on a server that a single request can crash.
- **M1 ∥ M0.** M1 is mostly front-end on existing APIs.
- **M2 → M3, M4.** Both depend on `can()`, categories and `owner_id`.
- **M3 ∥ M4.** They share only the permission map. Material-change emails in M3 use the M4 mailer; if M4 lands later, the M3 notification sits behind a flag.
- **M4 → M5.** Scoping needs roles and groups.

---

## 6. Testing strategy

| Layer | What | Where |
| --- | --- | --- |
| Unit | permission map, scope SQL builder, version-number assignment, ack "up to date" rule, email normalization | Vitest (server) |
| Integration | every endpoint against real Postgres (extends the existing 71-test suite); **permission matrix** (M5); concurrency tests for publish (M3) | Vitest + Supertest |
| Component | pages and components, `<Can>` gating, axe checks | Vitest + RTL (extends existing 73 tests) |
| E2E | golden paths above, at desktop and 390px | Playwright (new, M6; smoke from M1) |
| Email | template snapshots; outbox retry/backoff; webhook secret check + idempotency; Brevo transport against a mocked HTTP server (never the real API in CI) | Vitest |
| Migration | run each migration against a seeded "messy" DB (duplicate versions, mixed-case emails, orphaned files) | CI job |

---

## 7. Decision log

### Decided

| # | Question | Your answer | How the plan applies it |
| --- | --- | --- | --- |
| Q1 | Can one email belong to more than one company? | **No. Every company has unique emails**; one email maps to one company | No `memberships` table; API stays tenant-from-session. Globally unique `lower(email)` index (D7 fix becomes mandatory). Inviting an email registered elsewhere is rejected with a neutral message (mock 08) |
| Q2 | Approval step before publish? Editor rights? | **No approval flow.** Only Admins and Editors add, edit or update guidelines; **Editors can make amendments** | Editor role in scope with create/edit/publish/restore (§3.2), scoped to categories they're a member of (refined by D-10). Publish is immediate. Viewers are read + acknowledge only. Per-category editing reinstated by D-10 (M5) |
| Q3 | Email provider | **Brevo** | Brevo transactional API + outbox + delivery webhooks (§3.5). Mailpit for dev/CI. New mocks 13 (delivery status) and 14 (invite email) |

### Decided (round 2)

| # | Question | Your answer | How the plan applies it |
| --- | --- | --- | --- |
| D-4 | Is Owner a separate role? | **No.** The registrant is an Admin by default | Roles are Admin / Editor / Viewer. The "transfer ownership" feature, owner-only permissions and the one-owner index are removed. A last-active-Admin guard replaces them (§3.2, M4) |
| D-5 (was C1) | Who can upload guidelines? | **Only Editors and Admins** (the registrant is an Admin) | Upload endpoints require the `guidelines.create` permission (Admin, Editor). Existing `member` users: those who created/own a guideline → Editor, others → Viewer (M4 migration) |
| D-6 (was C2) | Who can archive/delete? | **Only Admins** (incl. the registrant) | `guidelines.archive` / `guidelines.delete` granted to Admin only |

### Decided (round 3)

| # | Topic | Your answer | How the plan applies it |
| --- | --- | --- | --- |
| D-7 | When do permission rules land? | **Per milestone, as planned** | D-5/D-6 arrive with M2 (`can()` helper) and M4 (roles). M0/M1 don't change who can do what |
| D-8 | `drizzle-kit` can't find `drizzle-orm` | **Add `drizzle-orm` at the root `package.json`**; rebuilding the lockfile is fine | Done: root devDependency, lockfile updated with npm 11 (only `drizzle-orm` moved, same version), CI workaround removed |
| D-9 | Node version | **24.12.0** | `.nvmrc` = `24.12.0`, `engines.node` = `^24.12.0`, CI reads `.nvmrc`. Both test suites and the build verified on 24.12.0 |
| D-10 (was C3) | Which guidelines can Editors edit? | **Only those they're a member of** | Categories get **editor groups**; Editors edit only in categories where they're in an editor group (§3.2). M4 interim: guidelines they own. M5 adds `category_editors`, seeded so nobody loses access; mocks 04–09 updated |

> **Roles shipped with M4** (D-7): `member` was split into Editor (people who created or own a guideline) and Viewer (everyone else). Viewers can no longer upload.

### Proceeding with the recommendation unless you say otherwise

| # | Question | Recommendation |
| --- | --- | --- |
| Q5 | Access granularity | Per category (not per individual guideline) |
| Q6 | Who decides minor vs. material | Publisher chooses; material is pre-selected; the choice is audit-logged |
| Q7 | Retention of superseded versions | Keep forever; configurable later |
| Q8 | In-app authoring | Out of scope now; the versioning model supports it later |

---

## 8. Out of scope (candidates for a later phase)

Confirmed out: **approval workflows** (Q2) and **multi-company membership** (Q1).

Later candidates: custom roles, SSO/SAML and SCIM provisioning, in-app authoring, e-signature-grade acknowledgments, marketing/newsletter email via Brevo, localization, billing/seats.

---

## Appendix A: design mocks

Mocks use Ant Design v5 conventions (the app's existing library), so each element maps to an existing component (`Layout.Sider`, `Table`, `Tabs`, `Drawer`, `Modal`, `Timeline`, `Progress`, `Segmented`, `Select mode="tags"`). Only theme tokens change. All 14 mocks share one dataset: 20 guidelines in 6 categories, 23 active members; a Viewer in the Engineering group sees 17. The editable source is `mocks/mocks.html`.

| # | Screen | Persona | Milestone |
| --- | --- | --- | --- |
| 01 | [Home: "needs your attention"](mocks/01-home-dashboard.png) | Viewer | M1 |
| 02 | [Guidelines library in the Company workspace](mocks/02-guidelines-library.png) | Admin | M1 + M2 |
| 03 | [Guideline detail page](mocks/03-guideline-detail.png) | Viewer | M1 + M3 |
| 04 | [Version history](mocks/04-version-history.png) | Editor | M3 |
| 05 | [Compare two versions](mocks/05-compare-versions.png) | Editor | M3 |
| 06 | [New version drawer](mocks/06-publish-new-version.png) | Editor | M3 |
| 07 | [Team](mocks/07-team-management.png) | Admin | M4 |
| 08 | [Invite members](mocks/08-invite-members.png) | Admin | M4 + M5 |
| 09 | [Roles & access](mocks/09-roles-and-access.png) | Admin | M4 + M5 |
| 10 | [Accept invitation](mocks/10-accept-invitation.png) | Invitee | M4 |
| 11 | [Library as a Viewer](mocks/11-viewer-restricted-library.png) | Viewer | M4 + M5 |
| 12 | [Mobile](mocks/12-mobile.png) | Viewer | M1 |
| 13 | [Pending invitations with Brevo delivery status](mocks/13-pending-invitations-delivery.png) | Admin | M4 |
| 14 | [Invitation email (sent via Brevo)](mocks/14-invitation-email.png) | Invitee | M4 |

### Mock 01: Home: "needs your attention"  
*Viewer · M1*. What a member must do, front and centre. Pending acknowledgments sorted by due date, with the change note so people know *why*; personal progress; explains their access.

![Mock 01](mocks/01-home-dashboard.png)

### Mock 02: Guidelines library in the Company workspace  
*Admin · M1 + M2*. Category panel and saved views (Drafts, Review due, Archived). 6 columns instead of 9; **one** row menu replaces 7 buttons. Acknowledgment % per guideline. Restricted categories shown with a lock.

![Mock 02](mocks/02-guidelines-library.png)

### Mock 03: Guideline detail page  
*Viewer · M1 + M3*. Linkable page with inline preview. Re-acknowledge banner states *which* version they acknowledged and *why* it changed; "What changed" panel.

![Mock 03](mocks/03-guideline-detail.png)

### Mock 04: Version history  
*Editor · M3*. Draft (numbered on publish) → published (current) → superseded. Change notes, minor/material, per-version acknowledgment stats, restore-to-draft, compare.

![Mock 04](mocks/04-version-history.png)

### Mock 05: Compare two versions  
*Editor · M3*. Metadata diff for every file type; extracted-text diff where available; side-by-side preview fallback.

![Mock 05](mocks/05-compare-versions.png)

### Mock 06: New version drawer  
*Editor · M3*. Required "What changed?", minor vs. material with consequences spelled out, save as draft or publish, optional notify. Current version stays live until publish.

![Mock 06](mocks/06-publish-new-version.png)

### Mock 07: Team  
*Admin · M4*. Role as inline select, groups, status, last active, per-person acknowledgment progress. The registering Admin is labelled, but has no special powers. **Deactivate** (signs out immediately) replaces delete.

![Mock 07](mocks/07-team-management.png)

### Mock 08: Invite members  
*Admin · M4 + M5*. Bulk emails with inline validation: already a member, or registered with another company (Q1, neutral wording). Role cards reflect Q2 (Editors add, amend and publish with no approval). Groups, plus a **preview of exactly what invitees will see**.

![Mock 08](mocks/08-invite-members.png)

### Mock 09: Roles & access  
*Admin · M4 + M5*. Role × permission matrix (what) and category visibility by group (which), with head-counts. Editors edit only categories whose *Edited by* group they're in (D-10); publish is immediate (Q2). Archive/delete is Admin-only (D-6). States the 404-not-403 rule.

![Mock 09](mocks/09-roles-and-access.png)

### Mock 10: Accept invitation  
*Invitee · M4*. Invitee sets their own password. Email locked to the invite; inviter, role and message shown; expiry visible; decline option.

![Mock 10](mocks/10-accept-invitation.png)

### Mock 11: Library as a Viewer  
*Viewer · M4 + M5*. Same page, different permissions: restricted categories, unpublished guidelines and drafts are **absent** (not greyed out); no create/edit affordances.

![Mock 11](mocks/11-viewer-restricted-library.png)

### Mock 12: Mobile  
*Viewer · M1*. Bottom tab bar, card lists, sticky thumb-reachable Acknowledge button.

![Mock 12](mocks/12-mobile.png)

### Mock 13: Pending invitations with Brevo delivery status  
*Admin · M4*. Delivery state per invite from Brevo webhooks (Sent → Delivered, Bounced/Blocked, Queued with automatic retry). Bounced invites surface a banner and *Fix & resend*. Resend issues a new link and invalidates the old one.

![Mock 13](mocks/13-pending-invitations-delivery.png)

### Mock 14: Invitation email (sent via Brevo)  
*Invitee · M4*. App-rendered template delivered through the Brevo transactional API. Subject names person and company, reply-to is the inviter, one CTA plus a fallback link, click tracking off, plain-text part, SPF/DKIM/DMARC aligned.

![Mock 14](mocks/14-invitation-email.png)

### Current state (for comparison)

| Desktop | Mobile (390px) |
| --- | --- |
| ![](current-state/guidelines-desktop.png) | ![](current-state/guidelines-mobile-390px.png) |

## Appendix B: defect repro commands (basis for M0 regression tests)

```bash
B=localhost:4000/api
# D1: crash (no auth needed for the first one)
curl -H 'Content-Type: application/json' -d '{"token":{},"password":"password123"}' $B/auth/reset-password  # process exits
curl -b admin.txt $B/guidelines/abc/download          # process exits
# D2: stored XSS
curl -b member.txt -F title=x -F "file=@evil.html;type=text/html" $B/guidelines
curl -sD - -o /dev/null -b admin.txt $B/guidelines/<id>/preview   # Content-Type: text/html, inline
# D3: removed user keeps access
curl -b admin.txt -X DELETE $B/users/<id>; curl -b removed.txt $B/guidelines   # 200
# D4: version race
for i in 1 2 3 4 5; do curl -s -b admin.txt -F "file=@doc.txt" $B/guidelines/<id>/versions & done; wait
psql -c "select version_number, count(*) from guideline_versions where guideline_id=<id> group by 1"   # 2 | 4
# D7: case-sensitive email
curl -b admin.txt -H 'Content-Type: application/json' -d '{"email":"Bob@Acme.test","password":"password123"}' $B/users  # 201 duplicate
```

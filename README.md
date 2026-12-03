# CRM Builder

A CRM portal where companies sign up, invite their team, and publish versioned guideline documents that people acknowledge.

- `client/` — React + TypeScript + Vite + Ant Design + Tailwind CSS
- `server/` — Node.js + TypeScript + Express + Drizzle ORM + Postgres

## Features

- **Auth**: company self-signup (the person who registers is an Admin), login/logout, forgot/reset password by email, self-service profile (name, email, password). Changing your password signs out your other devices
- **Groups & category access**: Admins group people (e.g. Engineering, Leadership) and decide per category who can **see** it (everyone, or only some groups) and whose Editors can **edit** it. Restricted guidelines are hidden entirely from everyone else: not in lists, search, counts or direct links. *Roles & access* shows the role matrix, category access, groups and a *Preview access as…*; each guideline has an **Access** tab explaining who can see it
- **Team & roles**: three roles. **Admin** (everything), **Editor** (add, amend and publish guidelines in the categories whose editor groups they're in; sees reports and the team), **Viewer** (read and acknowledge). Admins invite people by email, change roles, send password resets and **deactivate** people (signed out immediately, history kept) instead of deleting them. A company always keeps at least one active Admin
- **Invitations**: bulk email invites with a role and personal message; invitees set their own name and password on a public accept page. Pending invitations show email delivery status (queued, sent, delivered, bounced…) with resend, "fix & resend", copy-link and revoke. Links expire after 7 days and work once
- **Email**: transactional email (invitations, password resets, guideline changes, role changes) goes through a database outbox with retries, then to Brevo, Mailpit or the console (see [Email](#email))
- **Guidelines**: organised in categories (Admins manage them), with an owner, a status (draft / published / archived) and an optional review date. Archive instead of delete; permanent delete is Admin-only with typed confirmation. Allowed file types: PDF, DOCX, XLSX, PPTX, PNG, JPG, TXT, MD (max 25 MB), validated by file content, not just the extension
- **Version control**: every version is kept. Editors save drafts, then publish with a change note as a **minor** change (acknowledgments carry over) or a **material** one (everyone is asked to re-read, optionally by a due date, optionally notified by email). Restore copies an old version into a new draft. Compare any two versions with a text diff (PDF, Word, text and Markdown)
- **Acknowledgment tracking**: people acknowledge the exact version they read; reports show who is up to date
- **Home**: a personal dashboard of guidelines waiting for your acknowledgment (with due dates and what changed), recent updates and your progress
- **Audit log**: a company-scoped activity feed written as readable sentences, filterable by type, person and date
- **Responsive & accessible**: works down to phone width (bottom tab bar, card lists); WCAG AA colour contrast; keyboard skip link; ⌘K / Ctrl+K search

## Prerequisites

- Node.js **24.12.0** (pinned in `.nvmrc`; run `nvm use`). npm 11 ships with it
- Docker (for Postgres)

## Getting started

```bash
# 1. Install dependencies
npm install

# 2. Start Postgres (and Mailpit, a local inbox for email)
npm run docker:up

# 3. Configure environment
cp server/.env.example server/.env

# 4. Run migrations and seed data
npm run db:migrate
npm run db:seed

# 5. Start client + server in dev mode
npm run dev
```

- Client: http://localhost:5173
- Server API: http://localhost:4000
- Mailpit (when `MAIL_TRANSPORT=mailpit`): http://localhost:8025

The seed script creates a company and an admin user — check the console output for login credentials.

## Operations

The HTTP API is documented in [`docs/api.md`](docs/api.md).

| Command | Purpose |
| --- | --- |
| `npm run db:check-emails --workspace server` | Lists accounts whose emails differ only by case. Run before migrating an existing database (the M0 migration refuses to run while any exist) |
| `npm run uploads:audit --workspace server` | Reports orphaned, missing and legacy-type files in `UPLOAD_DIR`. Add `-- --quarantine` to move orphans aside. Never deletes anything |
| `npm run db:rehearse --workspace server -- --from-url <copy of production>` | Copies a database (anonymized), applies the pending migrations one by one with timings, and checks the result. Also `--from-dump`, `--template`, `--synthetic 500x30x60x4`. See the runbook below |
| `npm run features --workspace server -- list \| set <companyId> scoped_access on\|off \| clear …` | Per-company rollout switches (defaults come from `FEATURE_SCOPED_ACCESS=on\|off\|10%`) |

Set `TRUST_PROXY` (e.g. `1`) when the API runs behind a reverse proxy, so rate limiting sees real client IPs.

### Email

Emails are written to the `email_outbox` table in the same transaction as the change that caused them, and sent by a worker inside the API process (every 5 seconds, up to 5 attempts with backoff). A provider outage never loses an email, and nothing is sent for a change that rolled back.

| Variable | Purpose |
| --- | --- |
| `MAIL_TRANSPORT` | `console` (default: print to the server log), `mailpit` (local inbox, `docker compose up mailpit`), `brevo` (real delivery) |
| `MAIL_FROM`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO` | Sender. Invitations reply to the person who sent them |
| `APP_BASE_URL` | Public URL of the web app, used in links (defaults to `CLIENT_ORIGIN`) |
| `MAILPIT_URL` | Mailpit's HTTP API (default `http://localhost:8025`) |
| `BREVO_API_KEY` | Brevo transactional API key (keep it in your secrets manager) |
| `BREVO_WEBHOOK_SECRET` | Enables `POST /api/webhooks/brevo` for delivery reports. Configure the webhook in Brevo with `Authorization: Bearer <secret>` (or `?token=<secret>` in the URL) |
| `LEGACY_USER_CREATE` | `true` re-enables the retired "add a user with a password" endpoint during the rollout |

For Brevo, authenticate your sending domain (SPF, DKIM, DMARC) and turn **click tracking off** for transactional email, so invitation and reset links aren't rewritten. In non-production environments `/api/auth/forgot-password` also returns the reset token, so the flow works without an inbox.
Release notes and steps: [`m0-release.md`](docs/roadmap/runbooks/m0-release.md) (hardening), [`m2-m4-release.md`](docs/roadmap/runbooks/m2-m4-release.md) (categories, version control, roles and invitations) and [`m5-m6-release.md`](docs/roadmap/runbooks/m5-m6-release.md) (groups and category access, the contract migration, rollout switches).

Uploaded files go through a small storage interface (`server/src/lib/fileStore.ts`, `STORAGE_DRIVER=local` today), so an object store such as S3 can be added as another driver; its contract test is in `lib/__tests__/fileStore.test.ts`.
The improvement roadmap and design mocks are in [`docs/roadmap/`](docs/roadmap/README.md).

## Testing

Backend tests are integration tests run with Vitest + Supertest against a real `crm_builder_test` Postgres database (created automatically alongside `crm_builder` by `npm run docker:up`). Frontend tests use Vitest + React Testing Library.

CI (`.github/workflows/ci.yml` at the repository root) runs lint, a schema/migration drift check, both test suites and the build on every pull request, and the end-to-end tests in a second job (with Postgres and Mailpit services).

```bash
npm run test               # runs server tests, then client tests
npm run test --workspace server
npm run test --workspace client
npm run test:e2e           # end-to-end golden paths in Chromium (see below)
```

The server suite includes a **permission matrix** (`guidelines/__tests__/permissionMatrix.test.ts`): 7 kinds of person × 4 kinds of guideline × every guideline endpoint, plus a check that walks the Express router so no endpoint can be added without a row in it.

**End-to-end tests** (`e2e/`, Playwright) run the golden paths against the real server, client and Postgres, with their own database (`crm_builder_e2e`, recreated each run) and ports (API 4100, web 5180): register → invite (by email) → accept → read → acknowledge (also at phone width); draft → publish a material change → re-acknowledge with a diff; restricted-category isolation. Email goes to Mailpit when `MAILPIT_URL` is set (as in CI), otherwise to a small built-in inbox. First run: `npx playwright install chromium` in `e2e/`.

## UI component library & Storybook

Reusable UI primitives (`Button`, `Card`, `PageHeader`, `EmptyState`, `RoleBadge`, `AckProgress`, `UserAvatar`, `PasswordStrength`, …) live in `client/src/ui/`, each with a co-located Storybook story and Vitest test.

```bash
npm run storybook --workspace client        # dev server at http://localhost:6006
npm run build-storybook --workspace client  # static build
```

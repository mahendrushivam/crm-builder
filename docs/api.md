# CRM Builder API reference

All endpoints live under `/api`, exchange JSON (uploads are `multipart/form-data` with a `file`
field) and use the `token` session cookie set by sign-in. Errors are `{ "error": "message" }`
(5xx responses add a `requestId` that matches the server log).

**Who can do what.** Each endpoint needs a *permission*, which comes from the person's role
(`GET /api/roles` lists them):

| Role | Permissions |
| --- | --- |
| Admin | everything |
| Editor | `guidelines.view`, `guidelines.acknowledge`, `guidelines.create`, `guidelines.edit`, `guidelines.viewReports`, `team.view` |
| Viewer | `guidelines.view`, `guidelines.acknowledge` |

On top of that, **category access** decides *which* guidelines someone sees and edits
(`server/src/auth/scope.ts`): a restricted category is visible only to its access and editor groups
(and Admins); Editors edit only in categories whose editor groups they belong to. Anything a person
can't see answers **404**, exactly like something that doesn't exist. A missing permission answers
**403** regardless of which guideline was asked for. A deactivated person gets **401** everywhere.

Time stamps are ISO 8601. Lists are paginated with `page` (from 1) and `pageSize` (max 100) and
return `{ items, total, page, pageSize }`.

## Authentication and profile

| Method & path | Who | Body / query | Notes |
| --- | --- | --- | --- |
| `POST /auth/register` | anyone | `{ companyName, email, password, name? }` | Creates the company, a "General" category and its first Admin; signs in. 409 if the email is taken (one company per email) |
| `POST /auth/login` | anyone | `{ email, password }` | 401 wrong credentials, 403 deactivated, 429 rate-limited (10 per email per 15 min) |
| `POST /auth/logout` | anyone | | Clears the cookie |
| `GET /auth/me` | signed in | | `{ id, email, name, role, companyId, permissions[], features }` |
| `PATCH /auth/me` | signed in | `{ name? }` or `{ email?, newPassword?, currentPassword }` | The current password is needed only to change email or password. A new password signs out other sessions |
| `POST /auth/forgot-password` | anyone | `{ email }` | Always the same answer; emails a reset link to active accounts (outside production the token is also returned) |
| `POST /auth/reset-password` | anyone | `{ token, password }` | Single use; signs out every existing session |

## Guidelines

| Method & path | Permission | Body / query | Notes |
| --- | --- | --- | --- |
| `GET /guidelines` | `guidelines.view` | `search`, `categoryId`, `ownerId`, `needsMyAck=true`, `reviewOverdue=true`, `status=published\|archived\|drafts`, `sort=updated\|due`, paging | Only what you can see. `archived` needs `guidelines.viewArchived`; `drafts` lists drafts you can edit. Report viewers get `acknowledgedCount` and `audienceCount` per item |
| `GET /guidelines/summary` | `guidelines.view` | | `{ total, acknowledged, pending, reviewOverdue, drafts }` over what you can see |
| `GET /guidelines/owner-candidates` | `guidelines.editAny` | `categoryId?` | Admins, and Editors who can edit that category |
| `POST /guidelines` | `guidelines.create` | multipart: `title`, `file`, `description?`, `reviewDate?`, `categoryId?`, `changeSummary?`, `publish=false?` | Category must be one you can edit (403 otherwise; 400 "Category not found" if you can't see it). `publish=false` saves an unpublished draft. Files: PDF, DOCX, XLSX, PPTX, PNG, JPG, TXT, MD up to 25 MB, checked by content (415 otherwise) |
| `GET /guidelines/:id` | `guidelines.view` | | Includes `permissions: { edit, archive, delete, viewReports }`, `version`, `currentVersionId`, `ackRequiredFromVersion`, `ackDueAt`, `changeSummary`, `lastAcknowledgment`, `hasDraft`; report viewers get `memberCount` (the guideline's audience) |
| `GET /guidelines/:id/download`, `/preview` | `guidelines.view` | | The current file. Preview renders PDF, images and text inline (sandboxed); everything else downloads |
| `GET /guidelines/:id/access` | `guidelines.viewReports` | | Category, visibility, access and editor groups, and every person who can see it with the reason |
| `PATCH /guidelines/:id` | edit rights | `{ title, description?, reviewDate?, categoryId?, ownerId? }` | Moving needs edit rights in the target category; only Admins change the owner, who must be able to edit the category |
| `POST /guidelines/:id/archive`, `/unarchive` | `guidelines.archive` | | |
| `DELETE /guidelines/:id` | `guidelines.delete` | | Permanent, with every version and acknowledgment |

### Versions

| Method & path | Permission | Body / query | Notes |
| --- | --- | --- | --- |
| `GET /guidelines/:id/versions` | `guidelines.view` | | Newest first; the draft only for people who can edit |
| `GET /guidelines/:id/versions/:versionId/preview`, `/download` | `guidelines.view` | | |
| `POST /guidelines/:id/drafts` | edit rights | multipart: `file?`, `title?`, `description?`, `changeSummary?`, `changeType?` | Starts the draft (201) or replaces its file/details (200). One draft per guideline |
| `PATCH /guidelines/:id/drafts` | edit rights | `{ title?, description?, changeSummary?, changeType? }` | |
| `DELETE /guidelines/:id/drafts` | edit rights | | Discarding the draft of a never-published guideline deletes it |
| `POST /guidelines/:id/publish` | edit rights | `{ changeSummary, changeType: minor\|material, baseVersionId?, ackDueDate?, notify? }` | 409 with `currentVersion` if someone published after `baseVersionId`. Material (and first) publishes ask everyone to re-acknowledge; `notify` emails them |
| `POST /guidelines/:id/versions` | edit rights | multipart: `file`, `changeSummary?`, `changeType?` | Upload and publish in one step (kept for scripts) |
| `POST /guidelines/:id/versions/:versionId/restore` | edit rights | `{ replaceDraft? }` | Copies a published version into a new draft |
| `GET /guidelines/:id/compare` | `guidelines.view` | `from`, `to` (version ids) | Field changes and a line/word diff of the extracted text (`text.status`: available, identical, unavailable, too_large) |
| `POST /guidelines/:id/acknowledge` | `guidelines.acknowledge` | | Acknowledges the current version |
| `GET /guidelines/:id/acknowledgments` | `guidelines.viewReports` | | Everyone in the audience: up to date since, and the last version they acknowledged |

## Categories, groups and access

| Method & path | Permission | Body / query | Notes |
| --- | --- | --- | --- |
| `GET /categories` | `guidelines.view` | | Categories you can see, with counts, `visibility` and `canEdit`; Admins also get `accessGroups` and `editorGroups` |
| `POST /categories` | `categories.manage` | `{ name }` | |
| `PATCH /categories/:id` | `categories.manage` | `{ name?, visibility?: everyone\|restricted, accessGroupIds?, editorGroupIds? }` | Group lists replace the current ones |
| `PUT /categories/order` | `categories.manage` | `{ ids: [...] }` | Every category exactly once |
| `DELETE /categories/:id` | `categories.manage` | `moveTo?` | Required when the category isn't empty; the last category can't be deleted |
| `GET /groups` | `team.view` | | Groups with members and the categories they open (`canSee`) and edit (`canEdit`) |
| `POST /groups` | `team.manage` | `{ name, memberIds? }` | |
| `PATCH /groups/:id` | `team.manage` | `{ name?, memberIds? }` | `memberIds` replaces the members |
| `DELETE /groups/:id` | `team.manage` | | Restricted categories opened only by this group become Admins-only |
| `GET /groups/access-preview` | `team.manage` | `role` and `groupIds=1,2`, or `userId` | What that role and groups (or that person) would see and edit, per category |
| `GET /roles` | `team.view` | | Each role's permissions and active member count |

## Team and invitations

| Method & path | Permission | Body / query | Notes |
| --- | --- | --- | --- |
| `GET /users` | `team.view` | `search`, `role`, `status`, `groupId`, paging | Members with groups, last activity and acknowledgment progress; Admins also get pending invitations and the role-migration notice |
| `PATCH /users/:id` | `team.manage` | `{ role?, name? }` | Not your own role; the last active Admin can't be demoted (409). The person is emailed about a role change |
| `PUT /users/:id/groups` | `team.manage` | `{ groupIds }` | |
| `POST /users/:id/deactivate`, `/reactivate` | `team.manage` | | Deactivation signs them out everywhere and keeps their history |
| `POST /users/:id/password-reset` | `team.manage` | | Emails them a reset link |
| `POST /users` | `team.manage` | `{ email, password, role }` | Retired: 410 unless `LEGACY_USER_CREATE=true` |
| `GET /invitations` | `team.manage` | `filter=open\|attention\|expired\|revoked` | With delivery status, groups and resends left, plus counts per filter |
| `POST /invitations` | `team.manage` | `{ emails[], role, groupIds?, message?, dryRun?, send? }` | Per-address results: invited, already_member, pending, unavailable, invalid (`will_invite` on dry runs). `send: false` returns `inviteUrl` instead of emailing |
| `POST /invitations/:id/resend` | `team.manage` | `{ email? }` | New link (the old one stops working); `email` fixes a typo. 3 resends per day |
| `POST /invitations/:id/link` | `team.manage` | | A fresh link to share yourself |
| `DELETE /invitations/:id` | `team.manage` | | Revoke |
| `GET /invitations/lookup` | anyone | `token` | `{ status, companyName, … }`; details only while pending |
| `POST /invitations/accept` | anyone | `{ token, name, password }` | Creates the account with the invited role and groups, and signs in. 409 if already used, 410 if expired or revoked |
| `POST /invitations/decline` | anyone | `{ token }` | |

## Company, activity and webhooks

| Method & path | Permission | Notes |
| --- | --- | --- |
| `GET /companies/me` · `PATCH /companies/me { name }` | signed in · `company.manage` | |
| `GET /audit-logs` | `activity.view` | `type=guidelines\|team\|company\|signins\|profile`, `userId`, `from`, `to`, paging |
| `POST /webhooks/brevo` | shared secret | Brevo delivery events (single or batched). `Authorization: Bearer <BREVO_WEBHOOK_SECRET>` or `?token=`. 404 when no secret is configured |

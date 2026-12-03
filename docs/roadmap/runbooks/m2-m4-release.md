# M2–M4 release runbook (guidelines module, version control, team & roles)

These three milestones ship together as the "company workflow" release: categories and archive (M2), version control
with drafts, publishing and per-version acknowledgments (M3), and roles, invitations and email (M4). They add three
migrations that **change data**:

| Migration | What it does to existing data |
| --- | --- |
| `0004_m2_guidelines_module.sql` | Creates a **General** category per company and files every guideline there. Sets each guideline's owner and original author to whoever uploaded v1. Adds status (`published` / `archived`) |
| `0005_m3_version_control.sql` | Turns the old version archive into an explicit history: the current file becomes the **published** version, older rows become **superseded**, with publish dates reconstructed from the archive. Old versions are labelled *"Imported (before version control)"*. Existing acknowledgments are attached to the current version, so nobody has to re-acknowledge |
| `0006_m4_team_invitations.sql` | Replaces the `admin` / `member` roles with `admin` / `editor` / `viewer`. **Admins stay Admins. Members who created or own a guideline become Editors; all other members become Viewers.** Adds name, status, session version and last-active to users, plus the `invitations` and `email_outbox` tables |

All pending migrations run in **one transaction**. If any step fails, nothing is applied.

## What users will notice

| Change | Effect |
| --- | --- |
| Roles | Viewers can read and acknowledge only. Editors add guidelines and amend/publish the ones they own. Archive and delete are Admin-only. Admins see a one-time banner on **Team** listing who became an Editor |
| Team | Admins **invite** people by email instead of creating accounts with a password. People are **deactivated**, not deleted (signed out immediately; history kept). Editors see the team read-only |
| Versions | New versions start as drafts. Publishing asks for a change note and whether the change is **minor** (acknowledgments carry over) or **material** (everyone re-acknowledges, optionally by a due date and with an email) |
| Email | Invitations, password resets, role changes and (opt-in) material changes are emailed |
| Sessions | Deactivation and password changes sign people out everywhere. Existing sessions stay valid through the upgrade |

**API changes for anything that calls the API directly:** `POST /api/users` (add a user with a password) now returns
`410` unless `LEGACY_USER_CREATE=true`; `DELETE /api/users/:id` is gone (use `POST /api/users/:id/deactivate`); roles in
responses are `admin` / `editor` / `viewer`. `POST /api/guidelines/:id/versions` (upload and publish in one step) still works.

## Before deploying

1. **Back up** the database and the uploads directory.
2. **Email provider (Brevo).** Start this early: domain verification can take days.
   - Create the Brevo account; authenticate the sending domain (SPF, DKIM, DMARC records).
   - Create an API key and store it in your secrets manager as `BREVO_API_KEY`.
   - Turn **click tracking off** for transactional email (otherwise invite and reset links are rewritten).
   - Choose a webhook secret (`BREVO_WEBHOOK_SECRET`) and add a transactional webhook in Brevo pointing at
     `https://<api-host>/api/webhooks/brevo` with the header `Authorization: Bearer <secret>`, for the events
     *delivered, soft bounce, hard bounce, invalid email, blocked, spam, error*.
   - Check the plan's daily sending limit against your largest expected bulk invite.
   - Add Brevo to your list of sub-processors (it receives names and email addresses).
3. **Set the new environment variables** (see `server/.env.example`): `MAIL_TRANSPORT=brevo`, `MAIL_FROM`,
   `MAIL_FROM_NAME`, `MAIL_REPLY_TO` (optional), `APP_BASE_URL` (the public web URL used in links), `BREVO_API_KEY`,
   `BREVO_WEBHOOK_SECRET`. Until Brevo is ready you can deploy with `MAIL_TRANSPORT=console`: emails are queued and
   printed to the server log, and invitations can still be shared with **Copy invite link**.
4. **Preview the role migration** on the target database (read-only):
   ```sql
   SELECT u.email,
          CASE WHEN u.role = 'admin' THEN 'admin'
               WHEN EXISTS (SELECT 1 FROM guidelines g WHERE g.created_by = u.id OR g.owner_id = u.id) THEN 'editor'
               ELSE 'viewer' END AS new_role
   FROM users u ORDER BY u.company_id, new_role, u.email;
   ```
   If you're upgrading from before M2 (no `created_by` / `owner_id` yet), use `g.uploaded_by = u.id` instead.
   Share the list of new Editors with each company's Admins if roles matter to them.

## Deploying

1. `npm run db:migrate --workspace server`
2. Deploy the server and client builds. The server starts the email worker automatically
   (log line: `Email outbox worker started (MAIL_TRANSPORT=…)`).

## After deploying

1. **Smoke test**
   - Sign in as an Admin → **Team**: the role banner lists the new Editors; the numbers look right.
   - Invite yourself at a second address → the email arrives (check SPF/DKIM pass in the message headers) →
     the link opens the accept page → joining signs you in with the invited role.
   - **Team → Pending invitations** shows *Delivered* within a minute or so (that's the Brevo webhook working).
   - Open a guideline → **New version** → publish a **material** change → a Viewer sees *"This guideline changed
     since you last acknowledged it"* and **See what changed** shows the text diff.
2. **Watch the outbox** for the first day:
   ```sql
   SELECT status, count(*) FROM email_outbox GROUP BY status;
   SELECT to_email, attempts, last_error FROM email_outbox WHERE status IN ('queued','failed') ORDER BY id DESC LIMIT 20;
   ```
   `queued` rows with attempts > 0 are retrying (up to 5 attempts over ~8 minutes); `failed` means the provider refused
   the message or every attempt failed. Fix the cause (API key, sender domain) and resend from the Team page.
3. Once invitations are in use, make sure `LEGACY_USER_CREATE` is unset.

## Rolling back

The migrations are not reversible in place (they split roles and restructure version history). To roll back,
restore the database backup taken before deploying and redeploy the previous build. Email already sent can't be
recalled; invitations created after the deploy are lost with the restore.

## Known limitations

- The outbox worker runs inside each API process. With several instances they share the work safely
  (`FOR UPDATE SKIP LOCKED`), but rate limits (login, invitations) are still per instance.
- Editors edit the guidelines they **own**. Category editor groups (who can edit which category) and category
  visibility arrive with M5; until then everyone in a company can see every published guideline.
- Text comparison covers PDF, Word (.docx), text and Markdown. Spreadsheets, slides and images show file details only.

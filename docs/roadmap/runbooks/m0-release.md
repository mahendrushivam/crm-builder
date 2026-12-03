# M0 release runbook (foundations & hardening)

M0 ships security and data-integrity fixes (D1–D9 in `../README.md` §2.2). There are no new features, but it
includes **one data migration** (`server/drizzle/0003_m0_hardening.sql`) that can refuse to run, by design.
Read this before deploying to any environment with real data.

## What users will notice

| Change | User-visible effect |
| --- | --- |
| Upload allowlist | Only PDF, DOCX, XLSX, PPTX, PNG, JPG, TXT and MD can be uploaded. Anything else gets *"Unsupported file type…"* (HTTP 415). The file picker already filters to these types |
| Safe file serving | Previews render inline only for PDF, images and plain text. Other files download. Downloaded files now keep their extension (`Handbook.pdf` instead of `Handbook`) |
| Case-insensitive email | `Bob@Acme.com` and `bob@acme.com` are the same account. Login works regardless of case |
| Session revalidation | A removed user is signed out on their next request (previously up to 7 days later) |
| Rate limiting | 10 login attempts per email per 15 min (100 per IP), 5 password-reset requests per email per 15 min, 10 sign-ups per IP per hour. Users see *"Too many login attempts…"* |
| Errors | Unexpected errors return *"Internal server error"* with a reference id that matches the server log |

## Before deploying

1. **Back up** the database *and* the uploads directory. The migration changes data (lower-cases emails, repairs
   version history), and those changes can't be undone without a backup.
2. **Check for email collisions** against the target database:
   ```bash
   DATABASE_URL=... npm run db:check-emails --workspace server
   ```
   If it reports collisions, resolve them first (next section). The migration refuses to run while any exist,
   and applies nothing.
3. **Reverse proxy?** If the API runs behind a load balancer or reverse proxy, set `TRUST_PROXY` (e.g. `TRUST_PROXY=1`
   for one hop). Otherwise every request appears to come from the proxy's IP, and rate limits become global.
4. **More than one API instance?** The rate limiter is in-memory per process, so limits apply per instance. This is
   acceptable for now; move the store to Redis when scaling out.

### Resolving email collisions

Each group in the report is one real-world address with several accounts. Pick the account to keep (usually the
oldest, or the one that uploaded guidelines), then:

- **Same company:** merge the duplicate into the kept account:
  ```sql
  BEGIN;
  -- :keep = surviving user id, :drop = duplicate user id (same company_id!)
  UPDATE guidelines          SET uploaded_by = :keep WHERE uploaded_by = :drop;
  UPDATE guideline_versions  SET uploaded_by = :keep WHERE uploaded_by = :drop;
  DELETE FROM guideline_acknowledgments a
   WHERE a.user_id = :drop
     AND EXISTS (SELECT 1 FROM guideline_acknowledgments b WHERE b.user_id = :keep AND b.guideline_id = a.guideline_id);
  UPDATE guideline_acknowledgments SET user_id = :keep WHERE user_id = :drop;
  UPDATE audit_logs          SET user_id = :keep WHERE user_id = :drop;
  DELETE FROM password_reset_tokens WHERE user_id = :drop;
  DELETE FROM users WHERE id = :drop;
  COMMIT;
  ```
- **Different companies:** don't merge. Each email can belong to only one company (decision Q1). Contact the person
  and change one account's email to another address they control, or remove the account they no longer use.

Re-run `db:check-emails` until it prints `OK`.

## Deploying

1. Run migrations: `npm run db:migrate --workspace server`. All pending migrations run in **one transaction**; on
   failure the command prints the reason and the next step, and nothing is applied.
2. Deploy the new server and client builds.

What the migration does:
- lower-cases and trims all emails, then replaces the `users_email_unique` index with `users_email_lower_unique` on `lower(email)`;
- repairs version histories damaged by the concurrent-upload race (D4): exact duplicate archive rows are collapsed,
  the rest are renumbered `1..n` in upload order, and the current version becomes `n+1`. Every repaired guideline gets a
  `guideline.versions_repaired` entry in its company's activity log, recording before/after numbers;
- adds a unique index on `(guideline_id, version_number)`, so the race can't recur.

## After deploying

1. **Smoke test** (replace host and cookie as needed):
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" -H 'Content-Type: application/json' \
        -d '{"token":{},"password":"password123"}' https://HOST/api/auth/reset-password     # expect 400 (not a crash)
   curl -s -o /dev/null -w "%{http_code}\n" -b cookie.txt https://HOST/api/guidelines/abc  # expect 404
   ```
2. **Audit stored files** (read-only by default):
   ```bash
   npm run uploads:audit --workspace server
   ```
   - **Orphaned files** are files no guideline/version references: leftovers from deletions before M0, but also
     **uploads lost to the D4 race** (a "new version" that was overwritten by a concurrent upload). Cross-check with the
     `guideline.versions_repaired` activity entries before discarding anything. Move them aside with
     `-- --quarantine` (moves to `<UPLOAD_DIR>/_quarantine/<timestamp>/`; nothing is deleted), then delete that folder
     once you're satisfied.
   - **Missing files** are rows pointing at files that don't exist; those downloads return 404. Investigate (restore from backup).
   - **Not an allowed type** lists files uploaded before the allowlist (e.g. `.html`). They are already served safely
     (forced download or inert plain text), but consider asking their owners to re-upload as PDF.
3. **Watch** for a day: 5xx responses (each logs `[<requestId>] METHOD URL failed:`), 415s (users trying blocked file
   types; extend the allowlist in `server/src/lib/fileTypes.ts` if there's a legitimate need), and 429s (limits too tight?).

## Rollback

- **Application:** the previous app version runs against the migrated schema, with two caveats. Its login is
  case-sensitive again, so users must type their email in lower case. And two *simultaneous* "new version" uploads
  to the same guideline now hit the new unique index; the old code has no async error handling (D1), so that would
  crash the process. Treat a code rollback as short-term only.
- **Migration:** not reversible in place (emails were lower-cased, duplicate history rows removed). To fully revert,
  restore the database backup taken in step 1. Removing only the new indexes is possible but not recommended:
  ```sql
  DROP INDEX users_email_lower_unique; CREATE UNIQUE INDEX users_email_unique ON users (email);
  DROP INDEX guideline_versions_guideline_version_unique;
  DELETE FROM drizzle.__drizzle_migrations WHERE id = (SELECT max(id) FROM drizzle.__drizzle_migrations);
  ```

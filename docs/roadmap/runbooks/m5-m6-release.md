# M5–M6 release runbook (scoped access, contract migration, rollout)

This release adds **groups and category access** (M5) and finishes the data model (M6). It ships four
migrations:

| Migration | What it does | Can it refuse? |
| --- | --- | --- |
| `0007_m5_scoped_access.sql` | Adds groups, group members, category access and editor groups, invitation groups. **Seeds editor groups** so no Editor loses what they could edit: every category where Editors own guidelines gets a group "*<Category> editors*" containing them, set as the category's editor group (listed in the activity log as *"created N editor groups…"*). Every category stays visible to everyone | No |
| `0008_m6_contract.sql` | Drops the file columns on `guidelines` (`file_path`, `mime_type`, `file_size`, `version`, `uploaded_by`); files now live only on `guideline_versions` | **Yes**, if any published guideline has no current version, any unpublished one has no draft, or a file is referenced only by `guidelines`. It then changes nothing and tells you to rehearse |
| `0009_m6_indexes.sql` | Indexes for the team list, activity log and library order | No |
| `0010_m6_feature_flags.sql` | `company_features` (per-company rollout switches) | No |

All pending migrations run in one transaction. If you ship M2–M6 in one release, read
[`m2-m4-release.md`](m2-m4-release.md) too (Brevo setup, the role migration); the rehearsal below covers
every pending migration at once.

## What users will notice

| Change | Effect |
| --- | --- |
| Roles & access (Admins) | New page: role matrix, category access ("Visible to" / "Edited by"), groups, and *Preview access as…* |
| Restricted categories | Hidden entirely from people outside their groups: not in lists, search, counts, or direct links (those show "Guideline not found") |
| Editors | Edit only in categories whose editor groups they belong to. Thanks to the seeded groups, that's where they own guidelines today. **Editors who own nothing don't get a group**: an Admin adds them where they should edit |
| Team | Groups column and *Edit groups*; invitations can put people in groups; the invite dialog previews what they'll see |
| Guidelines | An **Access** tab (people who see reports): who can see it, and why |
| Acknowledgment numbers | Denominators now count only active people who can see the guideline, so percentages can go up for restricted categories |

## Before deploying

1. **Back up** the database and the uploads directory.
2. **Rehearse on a copy of production** (required for the contract migration):
   ```bash
   # On a server that can reach a copy of production (never the live database):
   DATABASE_URL=postgresql://…/postgres npm run db:rehearse --workspace server -- \
     --from-url postgresql://…/prod_copy --upload-dir /path/to/uploads --report rehearsal.md
   ```
   It copies the database (anonymized by default), applies each pending migration with timings, and checks:
   nothing lost (companies, people, guidelines, acknowledgments), every guideline has its current or
   draft version, version numbers are contiguous, every company keeps an active Admin, every version's
   file exists. It exits non-zero on any failure. Keep `rehearsal.md` with the release notes.
   Needs the PostgreSQL client tools (`pg_dump`, `psql`) for `--from-url` / `--from-dump`.
3. **Plan the maintenance window** from the rehearsal timings. Reference run on this project's sandbox
   (Postgres 16, shared machine) with generated data at production's current schema: 500 companies,
   15,000 people, 30,000 guidelines, 120,000 versions and 600,000 acknowledgments:

   | 0003 | 0004 | 0005 | 0006 | 0007 | 0008 | 0009 | 0010 | Total |
   | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
   | 0.8 s | 3.6 s | 12–33 s | 1.1 s | 0.1 s | 0.2 s | 0.1 s | < 0.1 s | ~20–50 s |

   0005 (version control) dominates: most of it is rewriting every acknowledgment to point at a version
   (about 7 s for 600,000 rows). The range is run-to-run variance on a shared machine; your rehearsal
   gives the real number. Guideline tables are locked for the duration, so plan a short read-only window.
4. **Decide the rollout** of restricted categories (next section) and set `FEATURE_SCOPED_ACCESS`.

## Deploying

1. `npm run db:migrate --workspace server`
2. Deploy the server and client builds.

## Rolling out restricted categories

Category restrictions are behind the `scoped_access` switch, so you can turn them on gradually:

1. Start with `FEATURE_SCOPED_ACCESS=off` and switch it on for your own company:
   `npm run features --workspace server -- set <companyId> scoped_access on`
2. Then a slice of customers: `FEATURE_SCOPED_ACCESS=10%` (a stable set of companies, by id).
3. Then everyone: `FEATURE_SCOPED_ACCESS=on` (the default).

Use `npm run features --workspace server -- list` to see each company's state, and `set … off` as a
per-company kill switch (everyone in that company then sees every category again, as before M5).
While it's off, Admins see a notice on Roles & access and can prepare groups in advance. Editing rights
(editor groups) apply regardless.

## After deploying

1. As an Admin: **Roles & access** shows the seeded "*… editors*" groups. Check them with the people
   concerned; add Editors who should edit elsewhere.
2. Restrict a test category to a group, publish a guideline in it, and check as a Viewer outside the
   group that it's absent from the list and search, and its link says "Guideline not found".
3. `npm run uploads:audit --workspace server` still reports 0 missing files.

## Rolling back

The contract migration drops columns, so there's no in-place rollback: restore the backup and redeploy
the previous build. For a problem with restricted categories only, switch `scoped_access` off instead
(globally or per company); no restore needed.

## End-to-end tests

`npm run test:e2e` runs the golden paths in a real browser against a fresh database (`crm_builder_e2e`)
and an inbox (Mailpit when `MAILPIT_URL` is set, otherwise a built-in sink). CI runs them with a Mailpit
service on every pull request.

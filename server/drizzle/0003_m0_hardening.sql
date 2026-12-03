-- M0 hardening. See docs/roadmap/README.md (M0) and docs/roadmap/runbooks/m0-release.md.
-- All pending migrations run in one transaction: if any step fails, nothing is applied.

-- ---------------------------------------------------------------------------------------
-- 1) D7: emails become case-insensitive identities.
--    Refuse to continue if lower-casing would make two existing accounts collide. Merging
--    accounts is a business decision, so it is never done automatically.
-- ---------------------------------------------------------------------------------------
DO $$
DECLARE
  collisions text;
BEGIN
  SELECT string_agg(normalized, ', ' ORDER BY normalized) INTO collisions
  FROM (SELECT lower(trim(email)) AS normalized FROM users GROUP BY 1 HAVING count(*) > 1) dupes;

  IF collisions IS NOT NULL THEN
    RAISE EXCEPTION 'M0 migration stopped: these emails belong to more than one account when compared case-insensitively: %', collisions
      USING HINT = 'Run "npm run db:check-emails --workspace server", resolve the duplicates (docs/roadmap/runbooks/m0-release.md), then migrate again. No changes were applied.';
  END IF;
END $$;
--> statement-breakpoint
UPDATE "users" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
--> statement-breakpoint
DROP INDEX "users_email_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------
-- 2) D4: repair version history corrupted by concurrent uploads, then enforce uniqueness.
--    A healthy guideline has archived versions numbered exactly 1..n and current version n+1.
-- ---------------------------------------------------------------------------------------
CREATE TEMP TABLE "m0_unhealthy_guidelines" AS
SELECT g.id AS guideline_id,
       g.company_id,
       g.version AS previous_current_version,
       coalesce(s.archived, 0) AS archived_before
FROM guidelines g
LEFT JOIN (
  SELECT guideline_id,
         count(*) AS archived,
         count(DISTINCT version_number) AS distinct_numbers,
         min(version_number) AS min_number,
         max(version_number) AS max_number
  FROM guideline_versions
  GROUP BY guideline_id
) s ON s.guideline_id = g.id
WHERE NOT (
  coalesce(s.distinct_numbers, 0) = coalesce(s.archived, 0)
  AND coalesce(s.min_number, 1) = 1
  AND coalesce(s.max_number, 0) = coalesce(s.archived, 0)
  AND g.version = coalesce(s.archived, 0) + 1
);
--> statement-breakpoint
-- Exact duplicates (same guideline, number and file) are the same version archived more than
-- once by racing requests: keep the earliest row, drop the copies.
DELETE FROM guideline_versions dup
USING guideline_versions keep
WHERE dup.guideline_id = keep.guideline_id
  AND dup.version_number = keep.version_number
  AND dup.file_path = keep.file_path
  AND dup.id > keep.id
  AND dup.guideline_id IN (SELECT guideline_id FROM m0_unhealthy_guidelines);
--> statement-breakpoint
-- Whatever remains is renumbered 1..n in upload order; the current version becomes n+1.
UPDATE guideline_versions v
SET version_number = r.new_number
FROM (
  SELECT id,
         row_number() OVER (PARTITION BY guideline_id ORDER BY created_at, id)::int AS new_number
  FROM guideline_versions
  WHERE guideline_id IN (SELECT guideline_id FROM m0_unhealthy_guidelines)
) r
WHERE v.id = r.id AND v.version_number <> r.new_number;
--> statement-breakpoint
UPDATE guidelines g
SET version = coalesce((SELECT count(*) FROM guideline_versions v WHERE v.guideline_id = g.id), 0) + 1
WHERE g.id IN (SELECT guideline_id FROM m0_unhealthy_guidelines);
--> statement-breakpoint
-- Leave a visible trail in each company's activity log.
INSERT INTO audit_logs (company_id, user_id, action, entity_type, entity_id, metadata)
SELECT u.company_id,
       NULL,
       'guideline.versions_repaired',
       'guideline',
       u.guideline_id,
       jsonb_build_object(
         'reason', 'Version history repaired: concurrent uploads had produced duplicate or out-of-order version numbers',
         'previousCurrentVersion', u.previous_current_version,
         'currentVersion', g.version,
         'archivedVersionsBefore', u.archived_before,
         'archivedVersionsAfter', g.version - 1
       )
FROM m0_unhealthy_guidelines u
JOIN guidelines g ON g.id = u.guideline_id;
--> statement-breakpoint
DROP TABLE "m0_unhealthy_guidelines";
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_versions_guideline_version_unique" ON "guideline_versions" USING btree ("guideline_id","version_number");

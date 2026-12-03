-- M6 contract phase (docs/roadmap/README.md, M6): files live only on guideline_versions.
-- Drops the copies on `guidelines` (file_path, mime_type, file_size, version, uploaded_by) that M3
-- kept in sync during the expand phase. Refuses to run, changing nothing, if any guideline still
-- depends on them.
DO $$
DECLARE
  unpublished_without_draft int;
  published_without_version int;
  files_only_on_guidelines int;
BEGIN
  SELECT count(*) INTO published_without_version FROM "guidelines" g
   WHERE g."status" <> 'draft' AND (g."current_version_id" IS NULL
      OR NOT EXISTS (SELECT 1 FROM "guideline_versions" v WHERE v."id" = g."current_version_id" AND v."status" = 'published'));
  SELECT count(*) INTO unpublished_without_draft FROM "guidelines" g
   WHERE g."status" = 'draft'
     AND NOT EXISTS (SELECT 1 FROM "guideline_versions" v WHERE v."guideline_id" = g."id" AND v."status" = 'draft');
  SELECT count(*) INTO files_only_on_guidelines FROM "guidelines" g
   WHERE NOT EXISTS (SELECT 1 FROM "guideline_versions" v WHERE v."file_path" = g."file_path");
  IF published_without_version + unpublished_without_draft + files_only_on_guidelines > 0 THEN
    RAISE EXCEPTION 'M6 contract: % published guideline(s) without a current version, % draft(s) without a draft version, % file(s) referenced only by guidelines',
      published_without_version, unpublished_without_draft, files_only_on_guidelines
      USING HINT = 'Run "npm run db:rehearse --workspace server" against a copy of this database for details (docs/roadmap/runbooks/m5-m6-release.md). No changes were applied.';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "guidelines" DROP CONSTRAINT "guidelines_uploaded_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "guidelines" DROP COLUMN "uploaded_by";--> statement-breakpoint
ALTER TABLE "guidelines" DROP COLUMN "file_path";--> statement-breakpoint
ALTER TABLE "guidelines" DROP COLUMN "mime_type";--> statement-breakpoint
ALTER TABLE "guidelines" DROP COLUMN "file_size";--> statement-breakpoint
ALTER TABLE "guidelines" DROP COLUMN "version";
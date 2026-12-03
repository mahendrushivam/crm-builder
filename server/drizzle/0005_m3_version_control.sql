-- M3: guideline version control (docs/roadmap/README.md, M3).
-- guideline_versions becomes the single source of truth for every version: draft → published → superseded.
-- The file columns on guidelines keep mirroring the current published version (expand/contract; dropped in M6).

CREATE TABLE "guideline_version_texts" (
	"version_id" integer PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"truncated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guideline_version_texts" ADD CONSTRAINT "guideline_version_texts_version_id_guideline_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."guideline_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- 1) New version columns (nullable while backfilling).
ALTER TABLE "guideline_versions" ALTER COLUMN "version_number" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "status" varchar(16) DEFAULT 'superseded' NOT NULL;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "original_filename" text;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "sha256" char(64);
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "change_summary" text;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "change_type" varchar(16);
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "restored_from_version_id" integer;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "created_by" integer;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "published_by" integer;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "published_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "current_version_id" integer;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "ack_required_from_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "ack_due_at" timestamp with time zone;
--> statement-breakpoint

-- 2) Existing archive rows become superseded versions. An archive row is written at the moment the
--    *next* version replaced it, so version k was published when row k-1 was written (v1: at creation).
UPDATE "guideline_versions" v SET
  "status" = 'superseded',
  "created_by" = v."uploaded_by",
  "published_by" = v."uploaded_by",
  "published_at" = coalesce(h."replaced_previous_at", g."created_at"),
  "updated_at" = v."created_at",
  "change_type" = CASE WHEN v."version_number" = 1 THEN 'initial' ELSE 'material' END,
  "change_summary" = CASE WHEN v."version_number" = 1 THEN 'Initial version' ELSE 'Imported (before version control)' END,
  "original_filename" = regexp_replace(v."file_path", '^[0-9a-fA-F-]{36}-', '')
FROM "guidelines" g,
  (SELECT "id", lag("created_at") OVER (PARTITION BY "guideline_id" ORDER BY "version_number") AS "replaced_previous_at"
   FROM "guideline_versions") h
WHERE g."id" = v."guideline_id" AND h."id" = v."id";
--> statement-breakpoint

-- 3) The current file of every guideline becomes its published version.
INSERT INTO "guideline_versions" (
  "guideline_id", "version_number", "status", "title", "description", "file_path", "original_filename",
  "mime_type", "file_size", "uploaded_by", "created_by", "published_by", "published_at",
  "change_type", "change_summary", "created_at", "updated_at"
)
SELECT
  g."id", g."version", 'published', g."title", g."description", g."file_path",
  regexp_replace(g."file_path", '^[0-9a-fA-F-]{36}-', ''),
  g."mime_type", g."file_size", g."uploaded_by", g."uploaded_by", g."uploaded_by",
  coalesce((SELECT max(v."created_at") FROM "guideline_versions" v WHERE v."guideline_id" = g."id"), g."created_at"),
  CASE WHEN g."version" = 1 THEN 'initial' ELSE 'material' END,
  CASE WHEN g."version" = 1 THEN 'Initial version' ELSE 'Imported (before version control)' END,
  coalesce((SELECT max(v."created_at") FROM "guideline_versions" v WHERE v."guideline_id" = g."id"), g."created_at"),
  coalesce((SELECT max(v."created_at") FROM "guideline_versions" v WHERE v."guideline_id" = g."id"), g."created_at")
FROM "guidelines" g;
--> statement-breakpoint
UPDATE "guidelines" g SET
  "current_version_id" = v."id",
  -- Before M3 every upload reset acknowledgments, i.e. every change was "material".
  "ack_required_from_version" = g."version"
FROM "guideline_versions" v
WHERE v."guideline_id" = g."id" AND v."status" = 'published';
--> statement-breakpoint

-- 4) Acknowledgments point at the version they were given for. Before M3 they were cleared on every
--    upload, so every existing acknowledgment is for the current version.
ALTER TABLE "guideline_acknowledgments" ADD COLUMN "guideline_version_id" integer;
--> statement-breakpoint
UPDATE "guideline_acknowledgments" a SET "guideline_version_id" = g."current_version_id"
FROM "guidelines" g WHERE g."id" = a."guideline_id";
--> statement-breakpoint
ALTER TABLE "guideline_acknowledgments" ALTER COLUMN "guideline_version_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ALTER COLUMN "created_by" SET NOT NULL;
--> statement-breakpoint

-- 5) Constraints and indexes.
ALTER TABLE "guideline_acknowledgments" ADD CONSTRAINT "guideline_acknowledgments_guideline_version_id_guideline_versions_id_fk" FOREIGN KEY ("guideline_version_id") REFERENCES "public"."guideline_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD CONSTRAINT "guideline_versions_restored_from_version_id_guideline_versions_id_fk" FOREIGN KEY ("restored_from_version_id") REFERENCES "public"."guideline_versions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD CONSTRAINT "guideline_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guideline_versions" ADD CONSTRAINT "guideline_versions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD CONSTRAINT "guidelines_current_version_id_guideline_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."guideline_versions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
DROP INDEX "guideline_acknowledgments_guideline_user_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_acknowledgments_version_user_unique" ON "guideline_acknowledgments" USING btree ("guideline_version_id","user_id");
--> statement-breakpoint
CREATE INDEX "guideline_acknowledgments_guideline_user_idx" ON "guideline_acknowledgments" USING btree ("guideline_id","user_id");
--> statement-breakpoint
DROP INDEX "guideline_versions_guideline_version_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_versions_guideline_version_unique" ON "guideline_versions" USING btree ("guideline_id","version_number") WHERE "guideline_versions"."version_number" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_versions_one_draft" ON "guideline_versions" USING btree ("guideline_id") WHERE "guideline_versions"."status" = 'draft';
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_versions_one_published" ON "guideline_versions" USING btree ("guideline_id") WHERE "guideline_versions"."status" = 'published';

-- M2: guidelines become a structured module of the company workspace (docs/roadmap/README.md, M2).
-- Expand → backfill → tighten, all in the migration transaction.

CREATE TABLE "guideline_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"name" varchar(100) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"visibility" varchar(16) DEFAULT 'everyone' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guideline_categories" ADD CONSTRAINT "guideline_categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "guideline_categories_company_name_unique" ON "guideline_categories" USING btree ("company_id",lower("name"));
--> statement-breakpoint
-- Every company starts with a "General" category; existing guidelines move into it.
INSERT INTO "guideline_categories" ("company_id", "name", "position")
SELECT "id", 'General', 0 FROM "companies";
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "category_id" integer;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "owner_id" integer;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "created_by" integer;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "status" varchar(16) DEFAULT 'published' NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
UPDATE "guidelines" g SET "category_id" = c."id"
FROM "guideline_categories" c
WHERE c."company_id" = g."company_id" AND c."name" = 'General';
--> statement-breakpoint
-- created_by / owner = the original author: the uploader of v1 (the first archived version) if the
-- guideline has history, else the current uploader. Before M2 the *last* uploader silently became
-- the only non-admin who could edit it (defect D6); this restores the author.
UPDATE "guidelines" g SET
  "created_by" = coalesce(
    (SELECT v."uploaded_by" FROM "guideline_versions" v
      WHERE v."guideline_id" = g."id" ORDER BY v."version_number", v."id" LIMIT 1),
    g."uploaded_by"),
  "updated_at" = coalesce(
    (SELECT max(v."created_at") FROM "guideline_versions" v WHERE v."guideline_id" = g."id"),
    g."created_at");
--> statement-breakpoint
UPDATE "guidelines" SET "owner_id" = "created_by";
--> statement-breakpoint
ALTER TABLE "guidelines" ALTER COLUMN "category_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ALTER COLUMN "owner_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ALTER COLUMN "created_by" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD CONSTRAINT "guidelines_category_id_guideline_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."guideline_categories"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD CONSTRAINT "guidelines_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guidelines" ADD CONSTRAINT "guidelines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "guidelines_company_category_status_idx" ON "guidelines" USING btree ("company_id","category_id","status");

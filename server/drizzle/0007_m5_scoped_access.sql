-- M5: permission-scoped guideline access (docs/roadmap/README.md, M5): groups, category visibility and
-- category editor groups. Expand-only; seeds editor groups so no Editor loses access.

CREATE TABLE "category_access" (
	"category_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	CONSTRAINT "category_access_category_id_group_id_pk" PRIMARY KEY("category_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "category_editors" (
	"category_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	CONSTRAINT "category_editors_category_id_group_id_pk" PRIMARY KEY("category_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "group_members" (
	"group_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	CONSTRAINT "group_members_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"name" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitation_groups" (
	"invitation_id" integer NOT NULL,
	"group_id" integer NOT NULL,
	CONSTRAINT "invitation_groups_invitation_id_group_id_pk" PRIMARY KEY("invitation_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "category_access" ADD CONSTRAINT "category_access_category_id_guideline_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."guideline_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_access" ADD CONSTRAINT "category_access_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_editors" ADD CONSTRAINT "category_editors_category_id_guideline_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."guideline_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_editors" ADD CONSTRAINT "category_editors_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_groups" ADD CONSTRAINT "invitation_groups_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_groups" ADD CONSTRAINT "invitation_groups_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "category_access_group_idx" ON "category_access" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "category_editors_group_idx" ON "category_editors" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_members_user_idx" ON "group_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "groups_company_name_unique" ON "groups" USING btree ("company_id",lower("name"));--> statement-breakpoint
ALTER TABLE "guideline_categories" ADD CONSTRAINT "guideline_categories_visibility_check" CHECK ("guideline_categories"."visibility" in ('everyone', 'restricted'));--> statement-breakpoint

-- D-10: Editors edit only categories whose editor groups they belong to. So nobody silently loses
-- what M4 let them edit (guidelines they own), each category where Editors own guidelines gets an
-- "<Category> editors" group containing those Editors, set as the category's editor group.
INSERT INTO "groups" ("company_id", "name")
SELECT DISTINCT c."company_id", left(c."name", 92) || ' editors'
FROM "guideline_categories" c
JOIN "guidelines" g ON g."category_id" = c."id"
JOIN "users" u ON u."id" = g."owner_id" AND u."role" = 'editor';--> statement-breakpoint
INSERT INTO "category_editors" ("category_id", "group_id")
SELECT c."id", gr."id"
FROM "guideline_categories" c
JOIN "groups" gr ON gr."company_id" = c."company_id" AND gr."name" = left(c."name", 92) || ' editors';--> statement-breakpoint
INSERT INTO "group_members" ("group_id", "user_id")
SELECT DISTINCT ce."group_id", g."owner_id"
FROM "category_editors" ce
JOIN "guidelines" g ON g."category_id" = ce."category_id"
JOIN "users" u ON u."id" = g."owner_id" AND u."role" = 'editor';--> statement-breakpoint
-- One activity entry per company listing the groups that were created (and who is in them).
INSERT INTO "audit_logs" ("company_id", "user_id", "action", "entity_type", "entity_id", "metadata")
SELECT gr."company_id", NULL, 'team.editor_groups_created', 'company', gr."company_id",
  jsonb_build_object('groups', jsonb_agg(jsonb_build_object(
    'name', gr."name",
    'members', (SELECT coalesce(jsonb_agg(u."email" ORDER BY u."email"), '[]'::jsonb)
                FROM "group_members" gm JOIN "users" u ON u."id" = gm."user_id" WHERE gm."group_id" = gr."id")
  ) ORDER BY gr."name"))
FROM "groups" gr
GROUP BY gr."company_id";

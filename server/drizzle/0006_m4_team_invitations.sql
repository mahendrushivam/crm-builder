-- M4: team, invitations & roles (docs/roadmap/README.md, M4; §3.4 invitations; §3.5 email outbox).

CREATE TABLE "email_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company_id" integer,
	"kind" varchar(32) NOT NULL,
	"to_email" varchar(255) NOT NULL,
	"subject" text NOT NULL,
	"payload" jsonb,
	"related_type" varchar(32),
	"related_id" integer,
	"status" varchar(16) DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_message_id" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"last_event_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"email" varchar(255) NOT NULL,
	"role" varchar(16) NOT NULL,
	"message" text,
	"token_hash" char(64) NOT NULL,
	"invited_by" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_user_id" integer,
	"revoked_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"last_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_role_check" CHECK ("invitations"."role" in ('admin', 'editor', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "name" varchar(120);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "status" varchar(16) DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_user_id_users_id_fk" FOREIGN KEY ("accepted_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_outbox_status_next_attempt_idx" ON "email_outbox" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "email_outbox_related_idx" ON "email_outbox" USING btree ("related_type","related_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_outbox_provider_message_id_unique" ON "email_outbox" USING btree ("provider_message_id") WHERE "email_outbox"."provider_message_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_token_hash_unique" ON "invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_one_open_per_email" ON "invitations" USING btree (lower("email")) WHERE "invitations"."accepted_at" IS NULL AND "invitations"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "invitations_company_idx" ON "invitations" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_status_check" CHECK ("users"."status" in ('active', 'deactivated'));--> statement-breakpoint

-- Roles: pg enum (admin|member) -> varchar + CHECK (admin|editor|viewer), so later roles need no ALTER TYPE.
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE varchar(16) USING "role"::text;--> statement-breakpoint

-- Split "member" (D-5): people who created or own a guideline become Editors so their work isn't
-- blocked; everyone else becomes a Viewer. Admins (including whoever registered the company) stay Admins.
-- One audit entry per company lists who became an Editor; Admins see it as a one-time banner on Team.
INSERT INTO "audit_logs" ("company_id", "user_id", "action", "entity_type", "entity_id", "metadata")
SELECT m."company_id", NULL, 'team.roles_migrated', 'company', m."company_id",
  jsonb_build_object(
    'editors', coalesce(jsonb_agg(jsonb_build_object('id', m."id", 'email', m."email") ORDER BY m."email") FILTER (WHERE m."works_on_guidelines"), '[]'::jsonb),
    'viewerCount', count(*) FILTER (WHERE NOT m."works_on_guidelines")
  )
FROM (
  SELECT u."id", u."email", u."company_id",
    -- (IN over a UNION is hashed once; an EXISTS with OR scanned every guideline per person.)
    u."id" IN (SELECT "created_by" FROM "guidelines" UNION SELECT "owner_id" FROM "guidelines") AS "works_on_guidelines"
  FROM "users" u WHERE u."role" = 'member'
) m
GROUP BY m."company_id";--> statement-breakpoint
UPDATE "users" u SET "role" = 'editor'
WHERE u."role" = 'member'
  AND u."id" IN (SELECT "created_by" FROM "guidelines" UNION SELECT "owner_id" FROM "guidelines");--> statement-breakpoint
UPDATE "users" SET "role" = 'viewer' WHERE "role" = 'member';--> statement-breakpoint

ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'viewer';--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" in ('admin', 'editor', 'viewer'));--> statement-breakpoint
DROP TYPE "public"."role";
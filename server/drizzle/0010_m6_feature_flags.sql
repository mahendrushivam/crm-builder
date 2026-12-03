-- M6 rollout: per-company feature switches (lib/features.ts). Rows override the FEATURE_<NAME> default.

CREATE TABLE "company_features" (
	"company_id" integer NOT NULL,
	"feature" varchar(64) NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_features_company_id_feature_pk" PRIMARY KEY("company_id","feature")
);
--> statement-breakpoint
ALTER TABLE "company_features" ADD CONSTRAINT "company_features_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
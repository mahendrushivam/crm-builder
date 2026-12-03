-- M6 index review (docs/roadmap/README.md, M6): indexes for the queries that grew with M4/M5,
-- found with EXPLAIN ANALYZE on a rehearsal database (500 companies, 15k people, 30k guidelines).

CREATE INDEX "audit_logs_company_created_idx" ON "audit_logs" USING btree ("company_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "guidelines_company_status_updated_idx" ON "guidelines" USING btree ("company_id","status","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "users_company_idx" ON "users" USING btree ("company_id","status");
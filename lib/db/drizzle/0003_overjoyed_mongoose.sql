DROP INDEX "conversations_contact_from_unique";--> statement-breakpoint
CREATE INDEX "conversations_agent_contact_idx" ON "conversations" USING btree ("assigned_agent_id","contact_phone");
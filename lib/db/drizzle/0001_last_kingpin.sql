ALTER TABLE "contacts" DROP CONSTRAINT "contacts_phone_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_owner_phone_unique" ON "contacts" USING btree ("owner_agent_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_unassigned_phone_unique" ON "contacts" USING btree ("phone") WHERE "contacts"."owner_agent_id" is null;--> statement-breakpoint
CREATE INDEX "contacts_phone_idx" ON "contacts" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "contacts_owner_idx" ON "contacts" USING btree ("owner_agent_id");
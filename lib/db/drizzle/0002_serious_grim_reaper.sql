ALTER TABLE "users" ADD COLUMN "parent_admin_id" integer;--> statement-breakpoint
ALTER TABLE "phones" ADD COLUMN "owner_admin_id" integer;--> statement-breakpoint
-- Preserve full access for administrators from installations that predate
-- the Super Admin -> Admin -> Agent hierarchy.
UPDATE "users" SET "role" = 'super_admin' WHERE "role" = 'admin';--> statement-breakpoint
CREATE INDEX "users_parent_admin_idx" ON "users" USING btree ("parent_admin_id");--> statement-breakpoint
CREATE INDEX "phones_owner_admin_idx" ON "phones" USING btree ("owner_admin_id");--> statement-breakpoint
-- Conversations are owned by their assigned agent/admin rather than by the
-- sender number. Backfill legacy rows so existing histories stay visible to
-- the right tenant and do not move when a number is reallocated.
UPDATE "conversations" AS c SET "assigned_agent_id" = p."assigned_agent_id"
  FROM "phones" p
  WHERE c."from_number" = p."number"
    AND c."assigned_agent_id" IS NULL
    AND p."assigned_agent_id" IS NOT NULL;--> statement-breakpoint
UPDATE "conversations" AS c SET "assigned_agent_id" = p."owner_admin_id"
  FROM "phones" p
  WHERE c."from_number" = p."number"
    AND c."assigned_agent_id" IS NULL
    AND p."owner_admin_id" IS NOT NULL;--> statement-breakpoint
UPDATE "conversations" AS c SET "assigned_agent_id" = ct."owner_agent_id"
  FROM "contacts" ct
  WHERE c."contact_id" = ct."id"
    AND c."assigned_agent_id" IS NULL
    AND ct."owner_agent_id" IS NOT NULL;
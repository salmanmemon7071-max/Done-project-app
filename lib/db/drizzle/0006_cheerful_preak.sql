CREATE TABLE "lead_scrape_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"triggered_by" text DEFAULT 'manual' NOT NULL,
	"pages" integer DEFAULT 0 NOT NULL,
	"listings_found" integer DEFAULT 0 NOT NULL,
	"with_phone" integer DEFAULT 0 NOT NULL,
	"inserted" integer DEFAULT 0 NOT NULL,
	"duplicates" integer DEFAULT 0 NOT NULL,
	"skipped_no_phone" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text DEFAULT 'autotrader' NOT NULL,
	"external_id" text NOT NULL,
	"source_url" text NOT NULL,
	"phone" text NOT NULL,
	"car_name" text NOT NULL,
	"price" integer,
	"price_formatted" text,
	"location" text,
	"image_url" text,
	"seller_type" text,
	"status" text DEFAULT 'available' NOT NULL,
	"claimed_by_agent_id" integer,
	"claimed_at" timestamp,
	"contact_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "lead_scrape_runs_started_idx" ON "lead_scrape_runs" USING btree ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_scrape_runs_one_running_unique" ON "lead_scrape_runs" USING btree ("status") WHERE "lead_scrape_runs"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "leads_source_external_unique" ON "leads" USING btree ("source","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_phone_unique" ON "leads" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "leads_status_idx" ON "leads" USING btree ("status");--> statement-breakpoint
CREATE INDEX "leads_claimed_by_idx" ON "leads" USING btree ("claimed_by_agent_id");--> statement-breakpoint
CREATE INDEX "leads_created_at_idx" ON "leads" USING btree ("created_at");
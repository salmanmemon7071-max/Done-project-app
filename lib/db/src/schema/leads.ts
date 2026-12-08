import { sql } from "drizzle-orm";
import {
  boolean, index, integer, pgTable, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * A lead scraped from a public AutoTrader.ca listing.
 *
 * `external_id` prevents the same listing being imported twice, while the
 * unique normalised phone prevents two agents receiving the same customer
 * even when a seller has posted more than one vehicle.
 */
export const leadsTable = pgTable("leads", {
  id: serial("id").primaryKey(),
  source: text("source").notNull().default("autotrader"),
  externalId: text("external_id").notNull(),
  sourceUrl: text("source_url").notNull(),
  phone: text("phone").notNull(),
  carName: text("car_name").notNull(),
  price: integer("price"),
  priceFormatted: text("price_formatted"),
  location: text("location"),
  imageUrl: text("image_url"),
  sellerType: text("seller_type"),
  status: text("status").notNull().default("available"), // available | claimed
  claimedByAgentId: integer("claimed_by_agent_id"),
  claimedAt: timestamp("claimed_at"),
  contactId: integer("contact_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("leads_source_external_unique").on(t.source, t.externalId),
  uniqueIndex("leads_phone_unique").on(t.phone),
  index("leads_status_idx").on(t.status),
  index("leads_claimed_by_idx").on(t.claimedByAgentId),
  index("leads_created_at_idx").on(t.createdAt),
]);

/** One row per scraper run; also used to show the latest result in the UI. */
export const leadScrapeRunsTable = pgTable("lead_scrape_runs", {
  id: serial("id").primaryKey(),
  status: text("status").notNull().default("running"), // running | success | failed
  triggeredBy: text("triggered_by").notNull().default("manual"), // manual | cron
  pages: integer("pages").notNull().default(0),
  listingsFound: integer("listings_found").notNull().default(0),
  withPhone: integer("with_phone").notNull().default(0),
  inserted: integer("inserted").notNull().default(0),
  duplicates: integer("duplicates").notNull().default(0),
  skippedNoPhone: integer("skipped_no_phone").notNull().default(0),
  error: text("error"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
}, (t) => [
  index("lead_scrape_runs_started_idx").on(t.startedAt),
  // Avoid two overlapping scraper invocations. Stale rows are cleared by the
  // scraper before it starts a new run.
  uniqueIndex("lead_scrape_runs_one_running_unique")
    .on(t.status)
    .where(sql`${t.status} = 'running'`),
]);

export const insertLeadSchema = createInsertSchema(leadsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertLead = z.infer<typeof insertLeadSchema>;
export type Lead = typeof leadsTable.$inferSelect;
export type LeadScrapeRun = typeof leadScrapeRunsTable.$inferSelect;
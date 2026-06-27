import { pgTable, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const ownershipTable = pgTable("ownership", {
  id: serial("id").primaryKey(),
  contactId: integer("contact_id").notNull().unique(),
  agentId: integer("agent_id").notNull(),
  assignedAt: timestamp("assigned_at").notNull().defaultNow(),
});

export const insertOwnershipSchema = createInsertSchema(ownershipTable).omit({ id: true, assignedAt: true });
export type InsertOwnership = z.infer<typeof insertOwnershipSchema>;
export type Ownership = typeof ownershipTable.$inferSelect;

import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const transferRequestsTable = pgTable("transfer_requests", {
  id: serial("id").primaryKey(),
  contactId: integer("contact_id").notNull(),
  fromAgentId: integer("from_agent_id").notNull(),
  toAgentId: integer("to_agent_id"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertTransferRequestSchema = createInsertSchema(transferRequestsTable).omit({ id: true, createdAt: true });
export type InsertTransferRequest = z.infer<typeof insertTransferRequestSchema>;
export type TransferRequest = typeof transferRequestsTable.$inferSelect;

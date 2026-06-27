import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const phonesTable = pgTable("phones", {
  id: serial("id").primaryKey(),
  number: text("number").notNull().unique(),
  assignedAgentId: integer("assigned_agent_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertPhoneSchema = createInsertSchema(phonesTable).omit({ id: true, createdAt: true });
export type InsertPhone = z.infer<typeof insertPhoneSchema>;
export type Phone = typeof phonesTable.$inferSelect;

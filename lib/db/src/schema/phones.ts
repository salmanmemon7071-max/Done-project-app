import { pgTable, serial, text, timestamp, integer, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const phonesTable = pgTable("phones", {
  id: serial("id").primaryKey(),
  number: text("number").notNull().unique(),
  ownerAdminId: integer("owner_admin_id"),
  assignedAgentId: integer("assigned_agent_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("phones_owner_admin_idx").on(t.ownerAdminId),
]);

export const insertPhoneSchema = createInsertSchema(phonesTable).omit({ id: true, createdAt: true });
export type InsertPhone = z.infer<typeof insertPhoneSchema>;
export type Phone = typeof phonesTable.$inferSelect;

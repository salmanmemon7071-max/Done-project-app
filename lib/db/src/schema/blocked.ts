import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const blockedNumbersTable = pgTable("blocked_numbers", {
  id: serial("id").primaryKey(),
  phone: text("phone").notNull().unique(),
  blockedById: integer("blocked_by_id"),
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertBlockedNumberSchema = createInsertSchema(blockedNumbersTable).omit({ id: true, createdAt: true });
export type InsertBlockedNumber = z.infer<typeof insertBlockedNumberSchema>;
export type BlockedNumber = typeof blockedNumbersTable.$inferSelect;

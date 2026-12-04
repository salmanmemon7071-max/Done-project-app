import { sql } from "drizzle-orm";
import { pgTable, serial, text, timestamp, boolean, integer, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const contactsTable = pgTable("contacts", {
  id: serial("id").primaryKey(),
  name: text("name"),
  phone: text("phone").notNull(),
  email: text("email"),
  isBlocked: boolean("is_blocked").notNull().default(false),
  ownerAgentId: integer("owner_agent_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({
  // Each agent can have their own contact record (and name) for the same phone.
  ownerPhoneUnique: uniqueIndex("contacts_owner_phone_unique").on(t.ownerAgentId, t.phone),
  // Keep unassigned contacts unique by phone as well.
  unassignedPhoneUnique: uniqueIndex("contacts_unassigned_phone_unique")
    .on(t.phone)
    .where(sql`${t.ownerAgentId} is null`),
  phoneIdx: index("contacts_phone_idx").on(t.phone),
  ownerIdx: index("contacts_owner_idx").on(t.ownerAgentId),
}));

export const insertContactSchema = createInsertSchema(contactsTable).omit({ id: true, createdAt: true });
export type InsertContact = typeof contactsTable.$inferInsert;
export type Contact = typeof contactsTable.$inferSelect;

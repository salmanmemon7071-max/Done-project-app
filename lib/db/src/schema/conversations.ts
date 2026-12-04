import { pgTable, serial, text, timestamp, boolean, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Conversations are owned per user: the same agent + customer reuses one
// conversation across sender numbers, while different agents may each have
// their own conversation for the same customer and sender number.
export const conversationsTable = pgTable("conversations", {
  id: serial("id").primaryKey(),
  contactPhone: text("contact_phone").notNull(),
  contactId: integer("contact_id"),
  assignedAgentId: integer("assigned_agent_id"),
  phoneNumberId: integer("phone_number_id"),
  fromNumber: text("from_number"),
  lastMessage: text("last_message"),
  lastMessageAt: timestamp("last_message_at"),
  unreadCount: integer("unread_count").notNull().default(0),
  isRead: boolean("is_read").notNull().default(true),
  isBlocked: boolean("is_blocked").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({
  agentContactUnique: uniqueIndex("conversations_agent_contact_unique")
    .on(t.assignedAgentId, t.contactPhone)
    .where(sql`${t.assignedAgentId} is not null`),
  unassignedContactFromUnique: uniqueIndex("conversations_unassigned_contact_from_unique")
    .on(t.contactPhone, t.fromNumber)
    .where(sql`${t.assignedAgentId} is null`),
  listOrderIdx: index("conversations_list_order_idx").on(t.isRead, t.lastMessageAt),
  fromNumberIdx: index("conversations_from_number_idx").on(t.fromNumber),
  lastMessageAtIdx: index("conversations_last_message_at_idx").on(t.lastMessageAt),
}));

export const insertConversationSchema = createInsertSchema(conversationsTable).omit({ id: true, createdAt: true });
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Conversation = typeof conversationsTable.$inferSelect;

import { pgTable, serial, text, timestamp, boolean, integer, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// A conversation is identified by the pair (fromNumber, contactPhone):
// the SAME our-number + same customer maps to one conversation, while a
// DIFFERENT our-number + same customer becomes a separate conversation.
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
  contactFromUnique: uniqueIndex("conversations_contact_from_unique").on(t.contactPhone, t.fromNumber),
  listOrderIdx: index("conversations_list_order_idx").on(t.isRead, t.lastMessageAt),
  fromNumberIdx: index("conversations_from_number_idx").on(t.fromNumber),
  lastMessageAtIdx: index("conversations_last_message_at_idx").on(t.lastMessageAt),
}));

export const insertConversationSchema = createInsertSchema(conversationsTable).omit({ id: true, createdAt: true });
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Conversation = typeof conversationsTable.$inferSelect;

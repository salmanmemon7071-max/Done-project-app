import { pgTable, serial, text, timestamp, integer, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const messagesTable = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull(),
  direction: text("direction").notNull(), // inbound | outbound
  body: text("body").notNull(),
  status: text("status").notNull().default("pending"), // pending | sent | delivered | failed
  fromNumber: text("from_number"),
  toNumber: text("to_number"),
  agentId: integer("agent_id"),
  telnyxMessageId: text("telnyx_message_id"),
  mediaUrl: text("media_url"), // inbound MMS picture/media URL (Telnyx-hosted)
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({
  conversationIdx: index("messages_conversation_id_idx").on(t.conversationId),
}));

export const insertMessageSchema = createInsertSchema(messagesTable).omit({ id: true, createdAt: true });
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Message = typeof messagesTable.$inferSelect;

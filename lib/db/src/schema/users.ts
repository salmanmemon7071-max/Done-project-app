import { pgTable, serial, text, timestamp, boolean, integer, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name"),
  email: text("email"),
  role: text("role").notNull().default("agent"), // super_admin | admin | agent
  parentAdminId: integer("parent_admin_id"),
  status: text("status").notNull().default("active"), // active | disabled
  isOnline: boolean("is_online").notNull().default(false),
  lastSeen: timestamp("last_seen"),
  tokenVersion: integer("token_version").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("users_parent_admin_idx").on(t.parentAdminId),
]);

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;

import { pgTable, serial, text, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const walletsTable = pgTable("wallets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().unique(),
  balance: numeric("balance", { precision: 12, scale: 4 }).notNull().default("0"),
  totalSmsUsage: numeric("total_sms_usage", { precision: 12, scale: 4 }).notNull().default("0"),
  totalVoipMinutes: numeric("total_voip_minutes", { precision: 12, scale: 4 }).notNull().default("0"),
  totalSpent: numeric("total_spent", { precision: 12, scale: 4 }).notNull().default("0"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const walletTransactionsTable = pgTable("wallet_transactions", {
  id: serial("id").primaryKey(),
  walletId: integer("wallet_id").notNull(),
  type: text("type").notNull(), // recharge | deduction | sms_usage | voip_usage
  amount: numeric("amount", { precision: 12, scale: 4 }).notNull(),
  balanceBefore: numeric("balance_before", { precision: 12, scale: 4 }).notNull(),
  balanceAfter: numeric("balance_after", { precision: 12, scale: 4 }).notNull(),
  note: text("note"),
  adminId: integer("admin_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertWalletSchema = createInsertSchema(walletsTable).omit({ id: true, createdAt: true });
export const insertWalletTransactionSchema = createInsertSchema(walletTransactionsTable).omit({ id: true, createdAt: true });
export type InsertWallet = z.infer<typeof insertWalletSchema>;
export type Wallet = typeof walletsTable.$inferSelect;
export type WalletTransaction = typeof walletTransactionsTable.$inferSelect;

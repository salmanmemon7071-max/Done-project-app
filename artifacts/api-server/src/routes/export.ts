import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, messagesTable, walletTransactionsTable } from "@workspace/db";
import { requireAuth, requireAdmin } from "../middlewares/auth.js";

const router = Router();

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map(h => JSON.stringify(row[h] ?? "")).join(","));
  }
  return lines.join("\n");
}

router.get("/export/contacts", requireAuth, requireAdmin, async (req, res) => {
  const contacts = await db.select().from(contactsTable);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=contacts.csv");
  res.send(toCsv(contacts as unknown as Record<string, unknown>[]));
});

router.get("/export/messages", requireAuth, requireAdmin, async (req, res) => {
  const messages = await db.select().from(messagesTable);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=messages.csv");
  res.send(toCsv(messages as unknown as Record<string, unknown>[]));
});

router.get("/export/wallet-transactions", requireAuth, requireAdmin, async (req, res) => {
  const txns = await db.select().from(walletTransactionsTable);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=wallet-transactions.csv");
  res.send(toCsv(txns as unknown as Record<string, unknown>[]));
});

export default router;

import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, conversationsTable, messagesTable, walletTransactionsTable, walletsTable } from "@workspace/db";
import { inArray } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import {
  conversationScope, getScopedContactOwnerIds, getScopedUserIds,
} from "../lib/access.js";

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

router.get("/export/contacts", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const ownerIds = await getScopedContactOwnerIds(req.user!);
  const contacts = await db.select().from(contactsTable)
    .where(ownerIds === null ? undefined : inArray(contactsTable.ownerAgentId, ownerIds));
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=contacts.csv");
  res.send(toCsv(contacts as unknown as Record<string, unknown>[]));
});

router.get("/export/messages", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const scope = await conversationScope(req.user!);
  const messages = await db.select().from(messagesTable).where(
    scope
      ? inArray(
          messagesTable.conversationId,
          db.select({ id: conversationsTable.id }).from(conversationsTable).where(scope),
        )
      : undefined,
  );
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=messages.csv");
  res.send(toCsv(messages as unknown as Record<string, unknown>[]));
});

router.get("/export/wallet-transactions", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const userIds = await getScopedUserIds(req.user!);
  let txns;
  if (userIds === null) {
    txns = await db.select().from(walletTransactionsTable);
  } else {
    const wallets = await db.select({ id: walletsTable.id }).from(walletsTable)
      .where(inArray(walletsTable.userId, userIds));
    txns = wallets.length
      ? await db.select().from(walletTransactionsTable)
          .where(inArray(walletTransactionsTable.walletId, wallets.map(w => w.id)))
      : [];
  }
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=wallet-transactions.csv");
  res.send(toCsv(txns as unknown as Record<string, unknown>[]));
});

export default router;
